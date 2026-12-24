use std::{fs, path::Path};

pub fn migrate(local: &Path, current: &Path) -> Result<(), &'static str> {
    let old = local.join("PassKeeper-Tauri");
    let error = "无法迁移旧版数据，请检查数据目录权限后重试";
    let exists = |path: &Path| path.try_exists().map_err(|_| error);
    if !exists(&old)? {
        return Ok(());
    }
    let lock = fs::OpenOptions::new()
        .create(true)
        .truncate(false)
        .read(true)
        .write(true)
        .open(old.join("instance.lock"))
        .map_err(|_| error)?;
    lock.try_lock()
        .map_err(|_| "请先退出旧版 PassKeeper，再打开新版")?;
    let files = ["location.json", "vault.pkv"];
    for name in files {
        if exists(&current.join(name))? {
            return Ok(());
        }
    }
    if !exists(&old.join("location.json"))? && !exists(&old.join("vault.pkv"))? {
        return Ok(());
    }
    if exists(&old.join("location.json"))? && exists(&old.join("vault.pkv"))? {
        return Err("旧目录中同时存在密码库和自定义位置记录，请检查数据位置");
    }
    for name in ["settings.json", "mini.ini", "location.json", "vault.pkv"] {
        let source = old.join(name);
        if !exists(&source)? {
            continue;
        }
        let dest = current.join(name);
        if exists(&dest)? {
            if files.contains(&name) {
                return Err("目标目录已有密码库，已停止迁移");
            }
            let previous = current.join(format!("{name}.previous"));
            if exists(&previous)? {
                return Err("目标目录存在同名设置备份，已停止迁移");
            }
            fs::rename(&dest, previous).map_err(|_| error)?;
        }
        fs::rename(source, dest).map_err(|_| error)?;
    }
    drop(lock);
    let _ = fs::remove_file(old.join("instance.lock"));
    let _ = fs::remove_dir(old);
    Ok(())
}
