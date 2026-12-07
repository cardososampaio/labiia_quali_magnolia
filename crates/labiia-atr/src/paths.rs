//! Paths the tools are given are relative to a root folder and never lead
//! out of it: no absolute paths, no `..`, no drive prefixes, and no link
//! whose real location is outside the root.

use std::path::{Component, Path, PathBuf};

/// Only plain names (and `.`) between separators.
fn plain(rel: &Path) -> bool {
    rel.components().all(|c| matches!(c, Component::Normal(_) | Component::CurDir))
}

/// An existing file or folder `rel` under `root`, whose real location (after
/// links) stays under the real `root`; `None` otherwise.
pub fn existing(root: &Path, rel: &str) -> Option<PathBuf> {
    let rel = Path::new(rel);
    if !plain(rel) {
        return None;
    }
    let real_root = std::fs::canonicalize(root).ok()?;
    let joined = root.join(rel);
    let real = std::fs::canonicalize(&joined).ok()?;
    real.starts_with(&real_root).then_some(joined)
}

/// A file `rel` under `root` to be written: its folders are created inside
/// the root, and neither they nor an existing file lead out of it.
pub fn for_writing(root: &Path, rel: &str) -> Option<PathBuf> {
    let rel_path = Path::new(rel);
    if !plain(rel_path) || rel_path.file_name().is_none() {
        return None;
    }
    let real_root = std::fs::canonicalize(root).ok()?;
    let joined = root.join(rel_path);
    let parent = joined.parent()?;
    // Each folder is checked before the next one is made inside it.
    let mut current = root.to_path_buf();
    if let Some(parent_rel) = rel_path.parent() {
        for part in parent_rel.components() {
            current.push(part);
            if !current.exists() {
                std::fs::create_dir(&current).ok()?;
            }
            if !std::fs::canonicalize(&current).ok()?.starts_with(&real_root) {
                return None;
            }
        }
    }
    if !std::fs::canonicalize(parent).ok()?.starts_with(&real_root) {
        return None;
    }
    if joined.exists() && !std::fs::canonicalize(&joined).ok()?.starts_with(&real_root) {
        return None;
    }
    if std::fs::symlink_metadata(&joined).is_ok_and(|m| m.file_type().is_symlink()) {
        return None;
    }
    Some(joined)
}
