use super::{json, text, validate, Path, Result, Uuid, Vault, V};
use std::{collections::HashSet, fs::File, io::Read};
use tauri::Url;
use zeroize::Zeroizing;

fn website(raw: &str) -> Option<Url> {
    let url = Url::parse(raw).ok()?;
    (matches!(url.scheme(), "http" | "https")
        && url.host_str().is_some()
        && url.username().is_empty()
        && url.password().is_none())
    .then_some(url)
}

fn key(item: &V) -> Option<(String, String)> {
    if item["card"].is_object() {
        return None;
    }
    Some((
        website(text(&item["url"]))?.origin().ascii_serialization(),
        text(&item["username"]).trim().to_owned(),
    ))
}

impl Vault {
    pub fn import_csv(&mut self, path: &Path) -> Result<V> {
        self.protection.as_ref().ok_or("LOCKED")?;
        const LIMIT: u64 = 32 * 1024 * 1024;
        let mut bytes = Zeroizing::new(Vec::new());
        File::open(path)
            .and_then(|f| f.take(LIMIT + 1).read_to_end(&mut bytes))
            .map_err(|_| "CSV_READ")?;
        if bytes.len() as u64 > LIMIT {
            return Err("CSV_SIZE");
        }
        let mut csv = csv::ReaderBuilder::new()
            .flexible(true)
            .from_reader(bytes.as_slice());
        let headers = csv.headers().map_err(|_| "CSV_FORMAT")?.clone();
        let column = |name: &str| {
            headers
                .iter()
                .position(|h| h.trim().eq_ignore_ascii_case(name))
        };
        let columns = (column("url"), column("username"), column("password"));
        let name = column("name");
        let note = column("note").or_else(|| column("notes"));
        let mut seen: HashSet<_> = self.items.iter().filter_map(key).collect();
        let mut rows = Vec::new();
        let mut failed = 0usize;
        for record in csv.records() {
            let (Ok(row), (Some(site), Some(user), Some(pass))) = (record, columns) else {
                failed += 1;
                continue;
            };
            if row.len() != headers.len() {
                failed += 1;
                continue;
            }
            let raw = row[site].trim();
            let Some(url) = website(raw) else {
                failed += 1;
                continue;
            };
            let username = row[user].trim();
            let title = name
                .map(|i| row[i].trim())
                .filter(|s| !s.is_empty())
                .unwrap_or_else(|| url.host_str().unwrap_or_default());
            let item = json!({
                "id": Uuid::new_v4().to_string(), "favorite": false, "title": title,
                "url": raw, "username": username, "password": &row[pass],
                "notes": note.map(|i| &row[i]).unwrap_or_default()
            });
            if row[pass].is_empty()
                || validate(&item).is_err()
                || rows.len() + self.items.len() >= 5000
                || !seen.insert((url.origin().ascii_serialization(), username.to_owned()))
            {
                failed += 1;
            } else {
                rows.push(item);
            }
        }
        let count = rows.len();
        if count == 0 {
            return Ok(json!({"ok":true,"count":0,"failed":failed}));
        }
        let mut next = self.items.clone();
        next.extend(rows);
        let Ok(mut result) = self.save_items(next) else {
            return Ok(json!({"ok":false,"count":0,"failed":failed+count}));
        };
        result["count"] = json!(count);
        result["failed"] = json!(failed);
        Ok(result)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn browser_csv() {
        let dir = std::env::temp_dir().join(Uuid::new_v4().to_string());
        let mut vault = Vault::new(dir.clone()).unwrap();
        let file = dir.join("test.csv");
        fs::write(&file, "\u{feff}name,url,username,password,note\r\n,https://example.com/login,lin,\" a,\"\"b \",\"第一行\n第二行\"\r\nB,https://EXAMPLE.com:443,lin,other,\r\nC,https://example.com,,x,\r\n").unwrap();
        assert_eq!(vault.import_csv(&file), Err("LOCKED"));
        vault.load(None).unwrap();
        let result = vault.import_csv(&file).unwrap();
        assert_eq!(result["count"], 1);
        assert_eq!(result["failed"], 2);
        assert!(result["items"][0].get("password").is_none());
        let mut reopened = Vault::new(dir.clone()).unwrap();
        reopened.load(None).unwrap();
        assert_eq!(reopened.items[0]["password"], " a,\"b ");
        assert_eq!(reopened.items[0]["title"], "example.com");
        assert_eq!(reopened.items[0]["notes"], "第一行\n第二行");
        let repeat = reopened.import_csv(&file).unwrap();
        assert_eq!(repeat["count"], 0);
        assert_eq!(repeat["failed"], 3);
        reopened
            .request("set", &json!(["test-master-password"]))
            .unwrap();
        fs::write(&file, "password,username,url\nx,test,http://example.org").unwrap();
        assert_eq!(reopened.import_csv(&file).unwrap()["count"], 1);
        fs::write(&file, "url,name\nx,y").unwrap();
        assert_eq!(reopened.import_csv(&file).unwrap()["failed"], 1);
        let mut protected = Vault::new(dir.clone()).unwrap();
        assert_eq!(protected.load(None), Err("LOCKED"));
        protected.load(Some("test-master-password")).unwrap();
        assert_eq!(protected.items.len(), 2);
        assert_eq!(protected.items[1]["password"], "x");
        fs::remove_file(file).unwrap();
        fs::remove_file(dir.join("vault.pkv")).unwrap();
        fs::remove_dir(dir).unwrap();
    }
}
