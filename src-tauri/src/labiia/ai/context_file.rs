//! The text of a context attachment in Word (.docx), OpenDocument (.odt) or
//! Rich Text (.rtf) for a thematic analysis: the researcher's interview guide
//! or data-collection instrument often exists only as a document. Only the
//! paragraphs' text is kept, one per line; formatting is not needed by the
//! model. PDFs are read by the window with the same reader as the viewer.

use magnolia_core::qdpx::codebook_outline::{DocumentKind, detect, read_document};
use tauri::ipc::{InvokeBody, Request};

/// The document's paragraphs as plain text, one per line. The error is a
/// code the window turns into a message: `old-word` for the binary .doc
/// format, `unsupported` for anything that is not a document, `unreadable`
/// for a damaged one.
pub fn document_text(data: &[u8], name: &str) -> Result<String, String> {
    let extension = name.rsplit_once('.').map_or("", |(_, ext)| ext);
    match detect(data, extension) {
        DocumentKind::Doc => Err("old-word".into()),
        DocumentKind::Unsupported | DocumentKind::Markdown => Err("unsupported".into()),
        kind => read_document(data, kind)
            .map(|paragraphs| paragraphs.into_iter().map(|p| p.text).collect::<Vec<_>>().join("\n"))
            .map_err(|_| "unreadable".into()),
    }
}

/// The text of an attached document, sent as the raw request body with its
/// file name in the `x-file-name` header (URI-encoded).
#[tauri::command]
pub async fn ai_context_text(request: Request<'_>) -> Result<String, String> {
    let name = request
        .headers()
        .get("x-file-name")
        .and_then(|v| v.to_str().ok())
        .and_then(|v| urlencoding::decode(v).ok())
        .map(|s| s.into_owned())
        .unwrap_or_default();
    let bytes = match request.body() {
        InvokeBody::Raw(b) => b.clone(),
        InvokeBody::Json(_) => return Err("unsupported".into()),
    };
    tauri::async_runtime::spawn_blocking(move || document_text(&bytes, &name))
        .await
        .map_err(|_| "unreadable".to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    fn docx(paragraphs: &[&str]) -> Vec<u8> {
        let body: String = paragraphs.iter().map(|p| format!("<w:p><w:r><w:t>{p}</w:t></w:r></w:p>")).collect();
        let xml = format!(
            r#"<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>{body}</w:body></w:document>"#
        );
        let mut out = Vec::new();
        {
            let mut zip = zip::ZipWriter::new(std::io::Cursor::new(&mut out));
            zip.start_file("word/document.xml", zip::write::SimpleFileOptions::default()).unwrap();
            zip.write_all(xml.as_bytes()).unwrap();
            zip.finish().unwrap();
        }
        out
    }

    #[test]
    fn a_word_attachment_gives_its_paragraphs_one_per_line() {
        let text = document_text(&docx(&["Roteiro da entrevista", "1. Como você chegou ao bairro?"]), "roteiro.docx").unwrap();
        assert_eq!(text, "Roteiro da entrevista\n1. Como você chegou ao bairro?");
    }

    #[test]
    fn an_old_word_file_or_another_file_is_refused_with_a_code() {
        assert_eq!(document_text(&[0xd0, 0xcf, 0x11, 0xe0, 0, 0], "roteiro.doc"), Err("old-word".into()));
        assert_eq!(document_text(b"%PDF-1.7", "roteiro.pdf"), Err("unsupported".into()));
        assert_eq!(document_text(b"PK\x03\x04 not a real zip", "roteiro.docx"), Err("unreadable".into()));
    }
}
