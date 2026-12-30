//! A second text reader for pages Tesseract reads badly: photographs of
//! documents, stained or patterned paper, faded letters, pages that are
//! crooked or lying on their side.
//!
//! Two small models of PP-OCRv5 (PaddleOCR, Apache-2.0) run on this computer:
//! one finds the lines of a page, the other reads each line. They are not part
//! of the program: the researcher downloads them if they want this reader.
//!
//! How the lines are cut out and how two readings are joined is adapted from
//! Rato de Biblioteca, by Bernardo Diniz Accioli de Vasconcellos (MIT, see
//! LICENSES.txt).

mod image;
mod merge;
mod reader;

pub use image::Page;
pub use merge::{Paragraphs, Word, merge};
pub use reader::{ReadWord, Reader, Turn};

/// Why a page wasn't read. The codes are those the interface explains.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Error {
    /// The picture of the page can't be opened.
    Image,
    /// The models are missing or are not the expected ones.
    Models,
    Engine,
    Cancelled,
}

impl Error {
    pub fn code(self) -> &'static str {
        match self {
            Error::Image => "ocr-image",
            Error::Models => "ocr-extra-missing",
            Error::Engine => "ocr-engine",
            Error::Cancelled => "ocr-cancelled",
        }
    }
}
