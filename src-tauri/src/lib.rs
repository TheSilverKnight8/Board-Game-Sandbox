//! The desktop app's native side. Everything the sandbox does lives in the web page
//! (TypeScript); Rust only reads and writes files for it, and hosts Tauri's dialog,
//! updater and process plugins. Bytes cross to the page as base64 text.

use base64::{engine::general_purpose::STANDARD, Engine as _};
use serde::Serialize;
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};

#[derive(Serialize)]
struct FileOut {
    /// Path from the folder that was read, with `/` between parts.
    path: String,
    /// The file's bytes, base64.
    data: String,
}

#[derive(Serialize)]
struct PathInfo {
    exists: bool,
    is_dir: bool,
    /// For a folder: whether it holds nothing (hidden files such as .DS_Store aside).
    is_empty: bool,
}

fn hidden(name: &str) -> bool {
    name.starts_with('.')
}

fn walk(base: &Path, dir: &Path, out: &mut Vec<FileOut>) -> Result<(), String> {
    let entries = fs::read_dir(dir).map_err(|e| format!("Could not read {}: {e}", dir.display()))?;
    for entry in entries {
        let entry = entry.map_err(|e| e.to_string())?;
        let name = entry.file_name().to_string_lossy().to_string();
        // Hidden files and folders (.git, .DS_Store) are not part of a project.
        if hidden(&name) {
            continue;
        }
        let path = entry.path();
        let kind = entry.file_type().map_err(|e| e.to_string())?;
        if kind.is_dir() {
            walk(base, &path, out)?;
        } else if kind.is_file() {
            let bytes = fs::read(&path).map_err(|e| format!("Could not read {}: {e}", path.display()))?;
            let rel = path.strip_prefix(base).map_err(|e| e.to_string())?;
            let rel = rel.components().map(|c| c.as_os_str().to_string_lossy().to_string()).collect::<Vec<_>>().join("/");
            out.push(FileOut { path: rel, data: STANDARD.encode(bytes) });
        }
    }
    Ok(())
}

/// Every file under `root`, hidden ones left out.
#[tauri::command]
fn read_tree(root: String) -> Result<Vec<FileOut>, String> {
    let base = PathBuf::from(&root);
    let mut out = Vec::new();
    walk(&base, &base, &mut out)?;
    out.sort_by(|a, b| a.path.cmp(&b.path));
    Ok(out)
}

#[tauri::command]
fn read_file(path: String) -> Result<String, String> {
    let bytes = fs::read(&path).map_err(|e| format!("Could not read {path}: {e}"))?;
    Ok(STANDARD.encode(bytes))
}

/// Writes a file whole, making its folders first. The bytes go to a temporary file
/// beside it that then replaces the old one, so a failed save never leaves half a file.
#[tauri::command]
fn write_file(path: String, data: String) -> Result<(), String> {
    let bytes = STANDARD.decode(data.as_bytes()).map_err(|e| e.to_string())?;
    let target = PathBuf::from(&path);
    if let Some(parent) = target.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("Could not make {}: {e}", parent.display()))?;
    }
    let name = target.file_name().ok_or("No file name")?.to_string_lossy().to_string();
    let temp = target.with_file_name(format!(".{name}.saving"));
    {
        let mut file = fs::File::create(&temp).map_err(|e| format!("Could not write {path}: {e}"))?;
        file.write_all(&bytes).map_err(|e| format!("Could not write {path}: {e}"))?;
        file.sync_all().map_err(|e| e.to_string())?;
    }
    fs::rename(&temp, &target).map_err(|e| format!("Could not write {path}: {e}"))?;
    Ok(())
}

#[tauri::command]
fn remove_file(path: String) -> Result<(), String> {
    match fs::remove_file(&path) {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(e) => Err(format!("Could not delete {path}: {e}")),
    }
}

#[tauri::command]
fn make_dir(path: String) -> Result<(), String> {
    fs::create_dir_all(&path).map_err(|e| format!("Could not make {path}: {e}"))
}

#[tauri::command]
fn path_info(path: String) -> PathInfo {
    let p = Path::new(&path);
    let is_dir = p.is_dir();
    let is_empty = is_dir
        && fs::read_dir(p)
            .map(|mut it| it.all(|e| e.map(|e| hidden(&e.file_name().to_string_lossy())).unwrap_or(false)))
            .unwrap_or(false);
    PathInfo { exists: p.exists(), is_dir, is_empty }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_process::init())
        .setup(|app| {
            #[cfg(desktop)]
            app.handle().plugin(tauri_plugin_updater::Builder::new().build())?;
            let _ = app;
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![read_tree, read_file, write_file, remove_file, make_dir, path_info])
        .run(tauri::generate_context!())
        .expect("error while running the app");
}
