//! Reads pages from the command line, to compare readers.
//!
//!   read <folder with the models> turn <page.png>...
//!   read <folder with the models> read <page.png>...
//!
//! `read` joins what Tesseract saw when `<page>.tesseract.json` is there. The
//! answer is one line of JSON a page.

use labiia_ocr::{Page, Paragraphs, Reader, Word, merge};
use std::path::Path;

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let models = Path::new(&args[0]);
    let threads = std::env::var("THREADS").ok().and_then(|n| n.parse().ok()).unwrap_or_else(|| std::thread::available_parallelism().map_or(2, |n| n.get().saturating_sub(2).clamp(1, 6)));
    let reader = Reader::open(&models.join("find.onnx"), &models.join("read.onnx"), threads).expect("the models");
    for path in &args[2..] {
        let page = Page::from_png(&std::fs::read(path).unwrap()).expect("a PNG");
        let started = std::time::Instant::now();
        if args[1] == "turn" {
            let turn = reader.turn(&page, &|| false).unwrap();
            println!("{}", serde_json::json!({ "page": path, "turn": turn, "ms": started.elapsed().as_millis() }));
            continue;
        }
        let words = reader.read(&page, &|| false).unwrap();
        let ms = started.elapsed().as_millis();
        let own: Vec<Word> = words.iter().map(|w| Word { text: w.text.clone(), confidence: w.confidence, bounds: w.bounds }).collect();
        let first: Option<Paragraphs> =
            std::fs::read(path.replace(".png", ".tesseract.json")).ok().map(|t| serde_json::from_slice(&t).unwrap());
        println!("{}", serde_json::json!({ "page": path, "own": own, "merged": merge(first.unwrap_or_default(), words), "ms": ms }));
    }
}
