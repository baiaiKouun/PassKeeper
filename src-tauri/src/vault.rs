use crate::crypto::{Protection, Result};
use serde_json::{json, Value as V};
use std::os::windows::ffi::OsStrExt;
use std::{
    fs,
    io::Write,
    path::{Path, PathBuf},
};
use uuid::Uuid;
use windows_sys::Win32::Storage::FileSystem::{
    MoveFileExW, MOVEFILE_REPLACE_EXISTING, MOVEFILE_WRITE_THROUGH,
};

pub fn save(file: &Path, data: &V) -> Result<()> {
    let temp = file.with_extension(format!("{}.tmp", Uuid::new_v4()));
    let wide = |p: &Path| {
        p.as_os_str()
            .encode_wide()
            .chain(Some(0))
            .collect::<Vec<_>>()
    };
    let result = (|| {
        let mut f = fs::File::create_new(&temp).map_err(|_| "SAVE_FAILED")?;
        f.write_all(data.to_string().as_bytes())
            .and_then(|_| f.sync_all())
            .map_err(|_| "SAVE_FAILED")?;
        drop(f);
        if unsafe {
            MoveFileExW(
                wide(&temp).as_ptr(),
                wide(file).as_ptr(),
                MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH,
            )
        } == 0
        {
            return Err("SAVE_FAILED");
        }
        Ok(())
    })();
    if result.is_err() {
        let _ = fs::remove_file(&temp);
    }
    result
}
fn read(file: &Path) -> Result<V> {
    let bytes = fs::read(file).map_err(|_| "vault-read-failed")?;
    serde_json::from_slice(&bytes).map_err(|_| "vault-corrupt")
}
fn text(v: &V) -> &str {
    v.as_str().unwrap_or_default()
}
fn grouped(v: &str, kind: &str) -> String {
    let digits = v.replace([' ', '-'], "");
    if kind == "居民身份证" {
        if digits.is_ascii() && matches!(digits.len(), 15 | 18) {
            let end = if digits.len() == 18 { 14 } else { 12 };
            return format!("{} {} {}", &digits[..6], &digits[6..end], &digits[end..]);
        }
        return digits;
    }
    let numeric = digits.bytes().all(|b| b.is_ascii_digit());
    let mut chars: Vec<char> = if numeric { digits.as_str() } else { v }.chars().collect();
    let n = chars.len();
    let cut = if n > 4 { n - 4 } else { n };
    chars[..cut].fill('•');
    if !numeric {
        return chars.iter().collect();
    }
    let bank = matches!(kind, "储蓄卡" | "信用卡");
    let mut out = String::new();
    for (i, c) in chars.iter().enumerate() {
        let split = if bank && n == 19 {
            matches!(i, 6 | 11 | 15)
        } else if bank && n > 4 {
            i == cut || i < cut && i % 4 == 0
        } else {
            i % 4 == 0
        };
        if i != 0 && split {
            out.push(' ')
        }
        out.push(*c)
    }
    out
}
fn is_bank_card(item: &V) -> bool {
    matches!(text(&item["card"]["kind"]), "储蓄卡" | "信用卡")
}
fn summary(i: &V) -> V {
    let mut v = json!({"id":i["id"],"title":i["title"],"username":i["username"],"favorite":i["favorite"],"hasPassword":!text(&i["password"]).is_empty()});
    if i["copyCount"].is_u64() {
        v["copyCount"] = i["copyCount"].clone();
    }
    if i["icon"].is_string() {
        v["icon"] = i["icon"].clone()
    }
    let c = &i["card"];
    if c.is_object() {
        v["username"] = json!(grouped(text(&i["username"]), text(&c["kind"])));
        v["card"] = json!({"kind":c["kind"],"issuer":c["issuer"],"finish":c["finish"],"hasExpiry":!text(&c["expiry"]).is_empty(),"hasCvv":!text(&c["cvv"]).is_empty()})
    }
    v
}
fn validate(i: &V) -> Result<()> {
    for (key, min, max) in [
        ("title", 1, 120),
        ("username", 1, 200),
        ("password", 0, 1024),
        ("notes", 0, 2000),
        ("url", 0, 400),
    ] {
        let val = i[key].as_str().ok_or("INVALID_INPUT")?;
        if val.encode_utf16().count() > max || val.trim().len() < min {
            return Err("INVALID_INPUT");
        }
    }
    if let Some(icon) = i["icon"].as_str() {
        if icon.len() > 87448
            || !(icon.starts_with("data:image/png;base64,")
                || icon.starts_with("data:image/webp;base64,"))
        {
            return Err("INVALID_INPUT");
        }
    }
    let c = &i["card"];
    if !c.is_null() {
        let kind = text(&c["kind"]);
        if !matches!(kind, "储蓄卡" | "信用卡" | "居民身份证" | "其他")
            || text(&c["issuer"]).trim().is_empty()
            || (is_bank_card(i) && !text(&i["password"]).is_empty())
            || c.get("password").is_some()
        {
            return Err("INVALID_INPUT");
        }
        let exp = text(&c["expiry"]);
        if is_bank_card(i)
            && !exp.is_empty()
            && !(exp.len() == 5
                && exp.is_ascii()
                && exp.as_bytes()[2] == b'/'
                && (1..=12).contains(&exp[..2].parse::<u8>().unwrap_or(0))
                && exp[3..].bytes().all(|b| b.is_ascii_digit()))
        {
            return Err("INVALID_INPUT");
        }
        if let Some(code) = c["cvv"].as_str() {
            if code.len() != 3 || !code.bytes().all(|b| b.is_ascii_digit()) {
                return Err("INVALID_INPUT");
            }
        }
    }
    Ok(())
}
pub struct Vault {
    anchor: PathBuf,
    pub dir: PathBuf,
    pub selected: Option<PathBuf>,
    pub settings: V,
    protection: Option<Protection>,
    items: Vec<V>,
}
impl Vault {
    pub fn new(anchor: PathBuf) -> Result<Self> {
        fs::create_dir_all(&anchor).map_err(|_| "SAVE_FAILED")?;
        let pointer = anchor.join("location.json");
        let dir = if pointer.exists() {
            let info = read(&pointer)?;
            let path = PathBuf::from(text(&info["dataDir"]));
            if !path.is_absolute() || !path.join("vault.pkv").is_file() {
                return Err("vault-read-failed");
            }
            path
        } else {
            anchor.clone()
        };
        let mut settings=read(&dir.join("settings.json")).ok().filter(V::is_object).unwrap_or(json!({"themeMode":"system","viewMode":"rows","closeAction":"ask","miniWidget":false}));
        settings["autoFill"] = json!(settings["autoFill"] == true);
        settings["hideTray"] =
            json!(settings["miniWidget"] == true && settings["hideTray"] == true);
        Ok(Self {
            anchor,
            dir,
            settings,
            selected: None,
            protection: None,
            items: vec![],
        })
    }
    pub fn configure(&mut self, patch: &V) -> Result<V> {
        let mut next = self.settings.clone();
        for (key, value) in patch.as_object().ok_or("INVALID_INPUT")? {
            if !match key.as_str() {
                "themeMode" => matches!(text(value), "system" | "light" | "dark"),
                "closeAction" => matches!(text(value), "tray" | "quit" | "ask"),
                "viewMode" => matches!(text(value), "rows" | "cards"),
                "miniWidget" | "autoFill" | "hideTray" => value.is_boolean(),
                _ => false,
            } {
                return Err("INVALID_INPUT");
            }
            next[key] = value.clone()
        }
        if next["miniWidget"] != true {
            next["hideTray"] = json!(false);
        }
        save(&self.dir.join("settings.json"), &next)?;
        self.settings = next;
        Ok(json!({"ok":true,"settings":self.settings}))
    }
    pub fn relocate(&mut self, target: &str) -> Result<()> {
        let path = self
            .selected
            .take()
            .filter(|p| p == Path::new(target))
            .ok_or("INVALID_INPUT")?;
        if path == self.dir {
            return Err("SAME_LOCATION");
        }
        let names = ["vault.pkv", "settings.json"];
        if names.iter().any(|n| path.join(n).exists()) {
            return Err("TARGET_OCCUPIED");
        }
        let mut created = Vec::new();
        let moved = (|| {
            for n in names {
                let src = self.dir.join(n);
                if n == "settings.json" && !src.exists() {
                    continue;
                }
                let dest = path.join(n);
                let mut file = fs::File::create_new(&dest).map_err(|_| "MOVE_FAILED")?;
                created.push(dest);
                let bytes = fs::read(src).map_err(|_| "MOVE_FAILED")?;
                file.write_all(&bytes)
                    .and_then(|_| file.sync_all())
                    .map_err(|_| "MOVE_FAILED")?;
            }
            save(&self.anchor.join("location.json"), &json!({"dataDir":path}))
        })();
        if let Err(e) = moved {
            for dest in created {
                let _ = fs::remove_file(dest);
            }
            return Err(e);
        }
        for n in names {
            let _ = fs::remove_file(self.dir.join(n));
        }
        self.dir = path;
        Ok(())
    }
    fn summaries(&self) -> Vec<V> {
        self.items.iter().map(summary).collect()
    }
    fn load(&mut self, pass: Option<&str>) -> Result<()> {
        if self.protection.is_some() {
            return Ok(());
        }
        let file = self.dir.join("vault.pkv");
        if !file.try_exists().map_err(|_| "vault-read-failed")? {
            let p = Protection::new(None)?;
            save(&file, &p.write(&[])?)?;
            self.protection = Some(p);
            return Ok(());
        }
        let raw = read(&file)?;
        if raw["header"]["keyProtection"] == "password" && pass.is_none() {
            return Err("LOCKED");
        }
        let p = Protection::load(&raw["header"], pass.unwrap_or(""))?;
        let mut items = p.read(&raw["payload"])?;
        for i in &mut items {
            if matches!(
                text(&i["card"]["kind"]),
                "会员卡" | "自定义卡" | "护照" | "驾驶证"
            ) {
                i["card"]["kind"] = json!("其他")
            }
            if !i["id"].is_string() || !i.is_object() {
                return Err("CORRUPT");
            }
            if is_bank_card(i) {
                i["password"] = json!("");
            }
        }
        self.items = items;
        self.protection = Some(p);
        Ok(())
    }
    pub fn request(&mut self, op: &str, args: &V) -> Result<V> {
        let id = text(&args[0]);
        if op == "bootstrap" {
            let status = match self.load(None) {
                Ok(()) => {
                    json!({"mode":self.protection.as_ref().unwrap().header["keyProtection"],"state":"unlocked","items":self.summaries()})
                }
                Err("LOCKED") => json!({"mode":"password","state":"locked"}),
                Err(e) => {
                    json!({"mode":"dpapi","state":"error","error":match e{"DPAPI_FAILED"=>"dpapi-failed","vault-read-failed"=>e,_=>"vault-corrupt"}})
                }
            };
            return Ok(
                json!({"status":status,"settings":self.settings,"vaultPath":self.dir.join("vault.pkv"),"version":env!("CARGO_PKG_VERSION")}),
            );
        }
        if op == "unlock" {
            self.load(Some(id))?;
            return Ok(json!({"ok":true,"items":self.summaries()}));
        }
        let p = self.protection.as_ref().ok_or("LOCKED")?;
        let index = || {
            self.items
                .iter()
                .position(|i| i["id"] == id)
                .ok_or("NOT_FOUND")
        };
        let file = self.dir.join("vault.pkv");
        match op {
            "get" => return Ok(json!({"ok":true,"item":self.items[index()?]})),
            "copy" => {
                let pos = index()?;
                let i = &self.items[pos];
                let field = text(&args[1]);
                let val = match field {
                    "password" if !is_bank_card(i) => &i[field],
                    "username" if i["card"].is_object() => &i[field],
                    "cvv" | "expiry" => &i["card"][field],
                    _ => return Err("INVALID_INPUT"),
                };
                let value = val
                    .as_str()
                    .filter(|s| !s.is_empty())
                    .ok_or("INVALID_INPUT")?;
                clipboard_win::set_clipboard_string(value).map_err(|_| "COPY_FAILED")?;
                if field == "password" && !i["card"].is_object() {
                    let count = i["copyCount"].as_u64().unwrap_or(0).saturating_add(1);
                    self.items[pos]["copyCount"] = json!(count);
                    let saved = p
                        .write(&self.items)
                        .and_then(|data| save(&file, &data))
                        .is_ok();
                    return Ok(json!({"ok":true,"copyCount":count,"countSaved":saved}));
                }
                return Ok(json!({"ok":true}));
            }
            "set" | "change" | "disable" => {
                if op == "set" {
                    if p.header["keyProtection"] != "dpapi" {
                        return Err("UNSUPPORTED");
                    }
                } else {
                    if p.header["keyProtection"] != "password" {
                        return Err("UNSUPPORTED");
                    }
                    Protection::load(&p.header, id)?;
                }
                let new = Protection::new(match op {
                    "set" => Some(id),
                    "change" => Some(text(&args[1])),
                    _ => None,
                })?;
                save(&file, &new.write(&self.items)?)?;
                self.protection = Some(new);
                return Ok(
                    json!({"ok":true,"mode":self.protection.as_ref().unwrap().header["keyProtection"],"items":self.summaries()}),
                );
            }
            _ => (),
        }
        let mut next = self.items.clone();
        match op {
            "create" | "update" => {
                let add = op == "create";
                let input = &args[if add { 0 } else { 1 }];
                validate(input)?;
                let mut item = if add {
                    if next.len() >= 5000 {
                        return Err("INVALID_INPUT");
                    }
                    json!({"id":Uuid::new_v4().to_string(),"favorite":false})
                } else {
                    next[index()?].clone()
                };
                if !add && item["card"].is_object() != input["card"].is_object() {
                    return Err("INVALID_INPUT");
                }
                for k in [
                    "title", "username", "password", "url", "notes", "card", "icon",
                ] {
                    if let Some(v) = input.get(k) {
                        if v.is_null() {
                            item.as_object_mut().unwrap().remove(k);
                        } else {
                            item[k] = v.clone()
                        }
                    }
                }
                if add {
                    next.push(item)
                } else {
                    next[index()?] = item
                }
            }
            "remove" => {
                next.remove(index()?);
            }
            "favorite" => {
                let value = args[1].as_bool().ok_or("INVALID_INPUT")?;
                let mut item = next.remove(index()?);
                item["favorite"] = json!(value);
                let pos = if value {
                    0
                } else {
                    next.iter()
                        .position(|i| i["favorite"] != true)
                        .unwrap_or(next.len())
                };
                next.insert(pos, item)
            }
            _ => return Err("INVALID_INPUT"),
        }
        self.save_items(next)
    }

    fn save_items(&mut self, next: Vec<V>) -> Result<V> {
        let p = self.protection.as_ref().ok_or("LOCKED")?;
        save(&self.dir.join("vault.pkv"), &p.write(&next)?)?;
        self.items = next;
        Ok(json!({"ok":true,"items":self.summaries()}))
    }
}

#[path = "autotype.rs"]
mod autotype;

#[path = "import.rs"]
mod import;
