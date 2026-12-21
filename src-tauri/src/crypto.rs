use aes_gcm::{
    aead::{rand_core::RngCore, Aead, OsRng, Payload},
    Aes256Gcm, KeyInit, Nonce,
};
use argon2::{Algorithm, Argon2, Params, Version};
use base64::{engine::general_purpose::STANDARD as B64, Engine};
use serde_json::{json, Value as V};
use windows_sys::Win32::{Foundation::LocalFree, Security::Cryptography::*};
use zeroize::{Zeroize, Zeroizing};
pub type Result<T> = std::result::Result<T, &'static str>;
pub type Key = Zeroizing<Vec<u8>>;
fn random(n: usize) -> Vec<u8> {
    let mut v = vec![0; n];
    OsRng.fill_bytes(&mut v);
    v
}
fn decode(v: &V) -> Result<Vec<u8>> {
    B64.decode(v.as_str().ok_or("CORRUPT")?)
        .map_err(|_| "CORRUPT")
}
fn dpapi(bytes: &[u8], protect: bool) -> Result<Key> {
    let input = CRYPT_INTEGER_BLOB {
        cbData: bytes.len() as u32,
        pbData: bytes.as_ptr() as *mut u8,
    };
    unsafe {
        let mut out = std::mem::zeroed();
        let ok = if protect {
            CryptProtectData(
                &input,
                std::ptr::null(),
                std::ptr::null(),
                std::ptr::null(),
                std::ptr::null(),
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut out,
            )
        } else {
            CryptUnprotectData(
                &input,
                std::ptr::null_mut(),
                std::ptr::null(),
                std::ptr::null(),
                std::ptr::null(),
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut out,
            )
        };
        if ok == 0 {
            return Err("DPAPI_FAILED");
        }
        let buf = std::slice::from_raw_parts_mut(out.pbData, out.cbData as usize);
        let result = Zeroizing::new(buf.to_vec());
        buf.zeroize();
        LocalFree(out.pbData.cast());
        Ok(result)
    }
}
fn derive(pass: &str, k: &V) -> Result<Key> {
    let param = |name: &str, lo: u64, hi: u64| {
        k[name]
            .as_u64()
            .filter(|n| (lo..=hi).contains(n))
            .map(|n| n as u32)
            .ok_or("CORRUPT")
    };
    if k["name"] != "argon2id" || k["hashLength"] != 32 {
        return Err("CORRUPT");
    }
    let params = Params::new(
        param("memoryCost", 8192, 262144)?,
        param("timeCost", 1, 10)?,
        param("parallelism", 1, 4)?,
        Some(32),
    )
    .map_err(|_| "CORRUPT")?;
    let mut out = Zeroizing::new(vec![0; 32]);
    Argon2::new(Algorithm::Argon2id, Version::V0x13, params)
        .hash_password_into(pass.as_bytes(), &decode(&k["salt"])?, &mut out)
        .map_err(|_| "CORRUPT")?;
    Ok(out)
}
fn aad(h: &V) -> Vec<u8> {
    let w = &h["wrappedKey"];
    let k = &h["kdf"];
    let params = if k.is_null() {
        V::Null
    } else {
        json!({"name":"argon2id","salt":k["salt"],"memoryCost":k["memoryCost"],"timeCost":k["timeCost"],"parallelism":k["parallelism"],"hashLength":32})
    };
    let wrap = if w["alg"] == "dpapi" {
        json!({"alg":"dpapi"})
    } else {
        json!({"alg":"aes-256-gcm","nonce":w["nonce"]})
    };
    json!({"format":"passkeeper-vault","version":1,"keyProtection":h["keyProtection"],"kdf":params,"wrappedKey":wrap}).to_string().into_bytes()
}
fn seal(key: &[u8], msg: &[u8], h: &V, iv: &[u8]) -> Result<V> {
    let mut buf = Aes256Gcm::new_from_slice(key)
        .map_err(|_| "CORRUPT")?
        .encrypt(Nonce::from_slice(iv), Payload { msg, aad: &aad(h) })
        .map_err(|_| "SAVE_FAILED")?;
    let tag = buf.split_off(buf.len() - 16);
    Ok(
        json!({"alg":"aes-256-gcm","nonce":B64.encode(iv),"ciphertext":B64.encode(buf),"tag":B64.encode(tag)}),
    )
}
fn open(key: &[u8], blob: &V, h: &V) -> Result<Key> {
    let iv = decode(&blob["nonce"])?;
    let tag = decode(&blob["tag"])?;
    if blob["alg"] != "aes-256-gcm" || iv.len() != 12 || tag.len() != 16 {
        return Err("CORRUPT");
    }
    let mut msg = decode(&blob["ciphertext"])?;
    msg.extend(tag);
    Aes256Gcm::new_from_slice(key)
        .map_err(|_| "CORRUPT")?
        .decrypt(
            Nonce::from_slice(&iv),
            Payload {
                msg: &msg,
                aad: &aad(h),
            },
        )
        .map(Zeroizing::new)
        .map_err(|_| "CORRUPT")
}
pub struct Protection {
    pub header: V,
    key: Key,
}
impl Protection {
    pub fn new(pass: Option<&str>) -> Result<Self> {
        let key = Zeroizing::new(random(32));
        let mut header =
            json!({"format":"passkeeper-vault","version":1,"keyProtection":"dpapi","kdf":null});
        if let Some(p) = pass {
            if !(8..=256).contains(&p.encode_utf16().count()) {
                return Err("INVALID_PASSWORD");
            }
            let iv = random(12);
            header["keyProtection"] = json!("password");
            header["kdf"] = json!({"name":"argon2id","salt":B64.encode(random(16)),"memoryCost":65536,"timeCost":3,"parallelism":1,"hashLength":32});
            header["wrappedKey"] = json!({"alg":"aes-256-gcm","nonce":B64.encode(&iv)});
            header["wrappedKey"] = seal(&derive(p, &header["kdf"])?, &key, &header, &iv)?;
        } else {
            header["wrappedKey"] = json!({"alg":"dpapi","data":B64.encode(&*dpapi(&key,true)?)})
        }
        Ok(Self { header, key })
    }
    pub fn load(h: &V, pass: &str) -> Result<Self> {
        if h["format"] != "passkeeper-vault" || h["version"] != 1 {
            return Err("CORRUPT");
        }
        let w = &h["wrappedKey"];
        let key = match h["keyProtection"].as_str() {
            Some("password") if w["alg"] == "aes-256-gcm" => {
                open(&derive(pass, &h["kdf"])?, w, h).map_err(|_| "WRONG_PASSWORD")?
            }
            Some("dpapi") if w["alg"] == "dpapi" && h["kdf"].is_null() => {
                dpapi(&decode(&w["data"])?, false)?
            }
            _ => return Err("CORRUPT"),
        };
        if key.len() != 32 {
            return Err("CORRUPT");
        }
        Ok(Self {
            key,
            header: h.clone(),
        })
    }
    pub fn read(&self, payload: &V) -> Result<Vec<V>> {
        let plain = open(&self.key, payload, &self.header)?;
        let mut data: V = serde_json::from_slice(&plain).map_err(|_| "CORRUPT")?;
        if !matches!(data["schemaVersion"].as_u64(), Some(1 | 2)) {
            return Err("CORRUPT");
        }
        serde_json::from_value(data["items"].take()).map_err(|_| "CORRUPT")
    }
    pub fn write(&self, items: &[V]) -> Result<V> {
        let version = if items.iter().any(|i| !i["card"].is_null()) {
            2
        } else {
            1
        };
        let msg = Zeroizing::new(json!({"schemaVersion":version,"items":items}).to_string());
        Ok(
            json!({"header":self.header,"payload":seal(&self.key,msg.as_bytes(),&self.header,&random(12))?}),
        )
    }
}
