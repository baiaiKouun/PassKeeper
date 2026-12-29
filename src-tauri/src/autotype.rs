use super::{text, Vault, V};
use crate::APP;
use std::{ffi::c_void, sync::Mutex};
use tauri::Manager;
use zeroize::Zeroizing;

fn origin(raw: &str) -> Option<String> {
    let url = tauri::Url::parse(raw).ok()?;
    if url.scheme() != "https" || !url.username().is_empty() || url.password().is_some() {
        return None;
    }
    Some(url.origin().ascii_serialization())
}

fn eligible(item: &V, site: &str) -> bool {
    !item["card"].is_object()
        && ["id", "username", "password"].iter().all(|&key| {
            let s = text(&item[key]);
            !s.is_empty() && !s.chars().any(char::is_control)
        })
        && origin(text(&item["url"])).as_deref() == Some(site)
}

fn matches<'a>(items: &'a [V], site: &str) -> Vec<&'a V> {
    let mut rows: Vec<_> = items.iter().filter(|i| eligible(i, site)).collect();
    rows.sort_by_key(|i| std::cmp::Reverse(i["copyCount"].as_u64().unwrap_or(0)));
    rows
}

fn wide(s: &str) -> Vec<u16> {
    s.encode_utf16().chain(Some(0)).collect()
}

unsafe fn read(ptr: *const u16, len: usize) -> Option<String> {
    if ptr.is_null() || len == 0 || len > 16384 {
        return None;
    }
    String::from_utf16(std::slice::from_raw_parts(ptr, len)).ok()
}

#[no_mangle]
unsafe extern "C" fn mini_accounts(
    url: *const u16,
    len: usize,
    ctx: *mut c_void,
    push: extern "C" fn(*mut c_void, *const u16, *const u16, *const u16, *const u16),
) {
    let Some(site) = read(url, len).and_then(|s| origin(&s)) else {
        return;
    };
    let Some(app) = APP.get() else { return };
    let state = app.state::<Mutex<Vault>>();
    let Ok(mut vault) = state.lock() else { return };
    if vault.settings["autoFill"] != true {
        return;
    }
    if vault.protection.is_none() {
        if !vault.dir.join("vault.pkv").is_file() || vault.load(None).is_err() {
            return;
        }
    }
    let label = wide(&site["https://".len()..]);
    for item in matches(&vault.items, &site) {
        push(
            ctx,
            label.as_ptr(),
            wide(text(&item["id"])).as_ptr(),
            wide(text(&item["username"])).as_ptr(),
            wide(text(&item["title"])).as_ptr(),
        );
    }
}

#[no_mangle]
unsafe extern "C" fn mini_value(
    url: *const u16,
    len: usize,
    id: *const u16,
    id_len: usize,
    username: *const u16,
    user_len: usize,
    password: bool,
    ctx: *mut c_void,
    send: extern "C" fn(*mut c_void, *const u16, usize) -> bool,
) -> bool {
    let Some(site) = read(url, len).and_then(|s| origin(&s)) else {
        return false;
    };
    let (Some(id), Some(user)) = (read(id, id_len), read(username, user_len)) else {
        return false;
    };
    let Some(app) = APP.get() else { return false };
    let state = app.state::<Mutex<Vault>>();
    let Ok(vault) = state.try_lock() else {
        return false;
    };
    let Some(row) = selected(&vault, &site, &id, &user) else {
        return false;
    };
    let value = Zeroizing::new(wide(text(
        &row[if password { "password" } else { "username" }],
    )));
    drop(vault);
    send(ctx, value.as_ptr(), value.len() - 1)
}

fn selected<'a>(vault: &'a Vault, site: &str, id: &str, user: &str) -> Option<&'a V> {
    if vault.settings["autoFill"] != true {
        return None;
    }
    vault.protection.as_ref()?;
    vault
        .items
        .iter()
        .find(|i| i["id"] == id && i["username"] == user && eligible(i, site))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn isolated_vault() {
        let dir = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
        let site = "https://example.com";
        let user = "lin@example.com";
        let vault = Vault::new(dir.clone()).unwrap();
        assert_eq!(vault.settings["autoFill"], false);
        std::fs::write(dir.join("settings.json"), r#"{"miniWidget":true}"#).unwrap();
        let mut vault = Vault::new(dir.clone()).unwrap();
        assert_eq!(vault.settings["autoFill"], false);
        vault.configure(&json!({"autoFill":true})).unwrap();
        vault.load(None).unwrap();
        vault.request("create",&json!([{"title":"demo","username":user,"password":"fake-demo-42","url":site,"notes":""}])).unwrap();
        let id = text(&vault.items[0]["id"]).to_owned();
        assert_eq!(matches(&vault.items, site).len(), 1);
        vault.request("set", &json!(["isolated-demo-key"])).unwrap();
        drop(vault);
        let mut vault = Vault::new(dir.clone()).unwrap();
        assert_eq!(vault.load(None), Err("LOCKED"));
        assert!(selected(&vault, site, &id, user).is_none());
        vault.load(Some("isolated-demo-key")).unwrap();
        assert!(selected(&vault, site, &id, user).is_some());
        vault.configure(&json!({"autoFill":false})).unwrap();
        assert!(selected(&vault, site, &id, user).is_none());
        assert_eq!(Vault::new(dir.clone()).unwrap().settings["autoFill"], false);
        vault.configure(&json!({"autoFill":true})).unwrap();
        assert!(selected(&vault, site, &id, user).is_some());
        assert!(selected(&vault, site, &id, "changed").is_none());
        vault.request("remove", &json!([id])).unwrap();
        assert!(selected(&vault, site, &id, user).is_none());
        std::fs::remove_file(dir.join("vault.pkv")).unwrap();
        std::fs::remove_file(dir.join("settings.json")).unwrap();
        std::fs::remove_dir(dir).unwrap();
    }

    #[test]
    fn imported_account() {
        let dir = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
        let mut vault = Vault::new(dir.clone()).unwrap();
        vault.load(None).unwrap();
        vault.configure(&json!({"autoFill":true})).unwrap();
        let file = dir.join("browser.csv");
        std::fs::write(
            &file,
            "url,username,password\nhttps://example.org/login,alice,test-only",
        )
        .unwrap();
        vault.import_csv(&file).unwrap();
        let list = matches(&vault.items, "https://example.org");
        assert_eq!(list.len(), 1);
        let id = text(&list[0]["id"]);
        assert!(selected(&vault, "https://example.org", id, "alice").is_some());
        assert!(selected(&vault, "https://other.org", id, "alice").is_none());
        std::fs::remove_file(file).unwrap();
        std::fs::remove_file(dir.join("vault.pkv")).unwrap();
        std::fs::remove_file(dir.join("settings.json")).unwrap();
        std::fs::remove_dir(dir).unwrap();
    }

    #[test]
    fn exact_https() {
        let site = origin("https://EXAMPLE.com:443/login").unwrap();
        for bad in [
            "http://example.com",
            "https://example.com.evil.test",
            "https://example.com:8443",
            "https://sub.example.com",
            "https://a@example.com",
        ] {
            assert_ne!(origin(bad).as_ref(), Some(&site));
        }
        assert_eq!(site, "https://example.com");
    }

    #[test]
    fn accounts_and_revalidation() {
        let mut rows: Vec<_> = (0..8).map(|n| json!({"id":n.to_string(),"username":format!("lin{n}@example.com"),"password":"测试!","url":"https://example.com/login","copyCount":n})).collect();
        rows[7]["card"] = json!({});
        rows[6]["password"] = json!("");
        let site = "https://example.com";
        let list = matches(&rows, site);
        assert_eq!(list.len(), 6);
        assert_eq!(list[0]["id"], "5");
        rows.remove(5);
        rows[4]["url"] = json!("https://example.com.evil.test");
        assert_eq!(matches(&rows, site)[0]["id"], "3");
    }
}
