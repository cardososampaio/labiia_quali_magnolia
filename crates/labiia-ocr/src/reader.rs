//! PP-OCRv5: finding the lines of a page and reading each one.

use crate::{Error, Page};
use rten::{Model, RunOptions, ThreadPool};
use rten_tensor::NdTensor;
use rten_tensor::prelude::*;
use std::path::Path;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};

/// The longer side of the page when looking for lines. More costs memory and finds nothing else.
const SIDE: f32 = 1600.0;
/// The height the model reads lines at.
const HEIGHT: usize = 48;
/// The widest line: about ten times a book's.
const WIDEST: f32 = 6000.0;
/// What the model can write, one a line, in its order. The space comes after the last.
const CHARACTERS: &str = include_str!("characters.txt");
/// Mean and deviation of each colour, as each model was trained.
const TO_FIND: [(f32, f32); 3] = [(0.485, 0.229), (0.456, 0.224), (0.406, 0.225)];
const TO_READ: [(f32, f32); 3] = [(0.5, 0.5); 3];
/// How many lines are read to tell which way up a page is.
const SAMPLE: usize = 8;
/// A sample read this surely is the right way up; no need to try the other.
const UPRIGHT: f32 = 0.9;

/// A word as this reader saw it.
#[derive(Clone, Debug)]
pub struct ReadWord {
    pub text: String,
    /// 0 to 100, on Tesseract's scale.
    pub confidence: f32,
    /// Left, top, right and bottom, in pixels.
    pub bounds: [f32; 4],
    pub ends_line: bool,
}

/// What brings a page upright: quarters clockwise first, then degrees clockwise.
#[derive(Clone, Copy, Debug, PartialEq, serde::Serialize)]
pub struct Turn {
    pub quarters: u8,
    pub degrees: f32,
}

/// A line of text: its centre, size, and how much it falls for each pixel to the right.
#[derive(Clone, Debug)]
struct Line {
    x: f32,
    y: f32,
    width: f32,
    height: f32,
    slope: f32,
    /// What was added around the letters.
    margin: f32,
}

/// What the finder saw: lines to be read, and how much text runs up or down the page.
struct Found {
    lines: Vec<Line>,
    across: f32,
    upright: f32,
}

pub struct Reader {
    find: Model,
    read: Model,
    /// All together, to find the lines.
    together: Arc<ThreadPool>,
    /// One each, to read several lines at once.
    each: Vec<Arc<ThreadPool>>,
}

impl Reader {
    pub fn open(find: &Path, read: &Path, threads: usize) -> Result<Reader, Error> {
        let threads = threads.max(1);
        let open = |path: &Path| Model::load_file(path).map_err(|_| Error::Models);
        Ok(Reader {
            find: open(find)?,
            read: open(read)?,
            together: Arc::new(ThreadPool::with_num_threads(threads)),
            each: (0..threads).map(|_| Arc::new(ThreadPool::with_num_threads(1))).collect(),
        })
    }

    /// The words of a page that is already upright, line by line.
    pub fn read(&self, page: &Page, cancelled: &(dyn Fn() -> bool + Sync)) -> Result<Vec<ReadWord>, Error> {
        let found = self.find(page, cancelled)?;
        Ok(self.read_lines(page, &found.lines, cancelled)?.into_iter().flat_map(|(words, _)| words).collect())
    }

    /// Which way the page has to be turned for its lines to run from left to right.
    pub fn turn(&self, page: &Page, cancelled: &(dyn Fn() -> bool + Sync)) -> Result<Turn, Error> {
        let found = self.find(page, cancelled)?;
        let sideways = found.upright > found.across;
        let mut best: Option<(f32, u8, Vec<Line>)> = None;
        for quarters in if sideways { [1, 3] } else { [0, 2] } {
            let turned;
            let (page, lines) = if quarters == 0 {
                (page, found.lines.clone())
            } else {
                turned = page.turned(quarters);
                let lines = self.find(&turned, cancelled)?.lines;
                (&turned, lines)
            };
            let sure = self.sureness(page, &lines, cancelled)?;
            let enough = sure >= UPRIGHT;
            // On a tie the page stays as it came.
            if best.as_ref().is_none_or(|b| sure > b.0 + 0.02) {
                best = Some((sure, quarters, lines));
            }
            if enough {
                break;
            }
        }
        let (sure, quarters, lines) = best.unwrap_or((0.0, 0, vec![]));
        // Nothing legible either way: no reason to turn it.
        if sure < 0.5 {
            return Ok(Turn { quarters: 0, degrees: 0.0 });
        }
        Ok(Turn { quarters, degrees: levelling(&lines) })
    }

    /// How surely the longest lines are read, weighted by their letters.
    fn sureness(&self, page: &Page, lines: &[Line], cancelled: &(dyn Fn() -> bool + Sync)) -> Result<f32, Error> {
        let mut longest = lines.to_vec();
        longest.sort_by(|a, b| (b.width / b.height).total_cmp(&(a.width / a.height)));
        longest.truncate(SAMPLE);
        let read = self.read_lines(page, &longest, cancelled)?;
        let (sum, letters) = read.iter().fold((0.0, 0.0), |(s, n), (words, sure)| {
            let count = words.iter().map(|w| w.text.chars().count()).sum::<usize>() as f32;
            (s + sure * count, n + count)
        });
        Ok(if letters > 0.0 { sum / letters } else { 0.0 })
    }

    fn find(&self, page: &Page, cancelled: &(dyn Fn() -> bool + Sync)) -> Result<Found, Error> {
        if cancelled() {
            return Err(Error::Cancelled);
        }
        let shrink = (SIDE / page.width.max(page.height) as f32).min(1.0);
        // The model only takes sides that are multiples of 32.
        let side = |v: usize| ((v as f32 * shrink / 32.0).round() as usize).max(1) * 32;
        let (w, h) = (side(page.width), side(page.height));
        let map = run::<4>(&self.find, &self.together, three_colours(&page.resized(w, h), w, h, &TO_FIND))?.to_vec();
        if map.len() != w * h {
            return Err(Error::Engine);
        }
        let (kx, ky) = (page.width as f32 / w as f32, page.height as f32 / h as f32);
        let mut found = Found { lines: vec![], across: 0.0, upright: 0.0 };
        for blob in blobs(&map, w) {
            match line_of(&blob, &map, w) {
                Shape::Line(l) => {
                    if l.width > 2.0 * l.height {
                        found.across += l.width;
                    }
                    found.lines.push(Line {
                        x: l.x * kx,
                        y: l.y * ky,
                        width: l.width * kx,
                        height: l.height * ky,
                        slope: l.slope * ky / kx,
                        margin: l.margin * kx,
                    });
                }
                Shape::Upright(length) => found.upright += length,
                Shape::Speck => {}
            }
        }
        Ok(found)
    }

    /// Each line's words, and how surely the line was read (0 to 1).
    fn read_lines(&self, page: &Page, lines: &[Line], cancelled: &(dyn Fn() -> bool + Sync)) -> Result<Vec<(Vec<ReadWord>, f32)>, Error> {
        let characters: Vec<&str> = CHARACTERS.lines().chain([" "]).collect();
        let next = AtomicUsize::new(0);
        let read = Mutex::new(vec![(vec![], 0.0); lines.len()]);
        let work = |pool: &Arc<ThreadPool>| -> Result<(), Error> {
            loop {
                if cancelled() {
                    return Err(Error::Cancelled);
                }
                let i = next.fetch_add(1, Ordering::Relaxed);
                let Some(line) = lines.get(i) else { return Ok(()) };
                let words = self.read_line(pool, page, line, &characters)?;
                read.lock().map_err(|_| Error::Engine)?[i] = words;
            }
        };
        std::thread::scope(|s| {
            let all: Vec<_> = self.each.iter().take(lines.len()).map(|pool| s.spawn(|| work(pool))).collect();
            all.into_iter().try_for_each(|t| t.join().unwrap_or(Err(Error::Engine)))
        })?;
        read.into_inner().map_err(|_| Error::Engine)
    }

    fn read_line(&self, pool: &Arc<ThreadPool>, page: &Page, line: &Line, characters: &[&str]) -> Result<(Vec<ReadWord>, f32), Error> {
        let w = (line.width / (line.height / HEIGHT as f32)).ceil().clamp(16.0, WIDEST) as usize;
        let out = run::<3>(&self.read, pool, three_colours(&cut_out(page, line, w), w, HEIGHT, &TO_READ))?;
        let (steps, signs) = (out.size(1), out.size(2));
        if steps == 0 || signs == 0 {
            return Err(Error::Engine);
        }
        // At each step, from left to right, the likeliest sign. Zero is "nothing", and one repeated counts once.
        let mut signs_read: Vec<(usize, f32, &str)> = vec![];
        let mut before = 0;
        for (step, p) in out.to_vec().chunks(signs).enumerate() {
            let (sign, sure) = p.iter().enumerate().fold((0, 0.0), |a, (i, &v)| if v > a.1 { (i, v) } else { a });
            if sign != 0
                && sign != before
                && let Some(text) = characters.get(sign - 1)
            {
                signs_read.push((step, sure, text));
            }
            before = sign;
        }
        let sure = signs_read.iter().map(|s| s.1).sum::<f32>() / signs_read.len().max(1) as f32;
        Ok((words_of(&signs_read, line, steps), sure))
    }
}

/// From the signs of a line to its words, each going from one space to the next.
fn words_of(signs: &[(usize, f32, &str)], line: &Line, steps: usize) -> Vec<ReadWord> {
    let place = |step: usize| (step as f32 + 0.5) / steps as f32 * line.width;
    let (first, last) = (line.margin * 0.8, line.width - line.margin * 0.8);
    let slack = line.height * 0.1;
    let mut words: Vec<ReadWord> = vec![];
    let mut i = 0;
    while i < signs.len() {
        if signs[i].2 == " " {
            i += 1;
            continue;
        }
        let end = (i..signs.len()).find(|&j| signs[j].2 == " ").unwrap_or(signs.len());
        let from = if i == 0 { first } else { (place(signs[i - 1].0) + slack).min(place(signs[i].0)) };
        let to = if end == signs.len() { last } else { (place(signs[end].0) - slack).max(place(signs[end - 1].0)) };
        let sure = signs[i..end].iter().map(|s| s.1).sum::<f32>() / (end - i) as f32;
        // The letters take the middle of the strip; their foot is a little below its centre.
        let middle = line.y + ((from + to) / 2.0 - line.width / 2.0) * line.slope;
        let left = line.x - line.width / 2.0;
        words.push(ReadWord {
            text: signs[i..end].iter().map(|s| s.2).collect(),
            confidence: scale(sure),
            bounds: [left + from, middle - line.height * 0.33, left + to.max(from + 1.0), middle + line.height * 0.22],
            ends_line: false,
        });
        i = end;
    }
    if let Some(word) = words.last_mut() {
        word.ends_line = true;
    }
    words
}

/// This reader is an optimist: below 0.8 it was nearly always wrong. On
/// Tesseract's scale, that is about 60 in 100.
fn scale(sure: f32) -> f32 {
    (100.0 - (1.0 - sure) * 180.0).clamp(0.0, 100.0)
}

/// Degrees to turn the page clockwise for its lines to be level: the median of
/// the long ones, each counting by its length. A hair's breadth is left alone.
fn levelling(lines: &[Line]) -> f32 {
    let mut slopes: Vec<(f32, f32)> = lines.iter().filter(|l| l.width > 8.0 * l.height).map(|l| (l.slope, l.width)).collect();
    if slopes.len() < 2 {
        return 0.0;
    }
    slopes.sort_by(|a, b| a.0.total_cmp(&b.0));
    let half = slopes.iter().map(|s| s.1).sum::<f32>() / 2.0;
    let mut sum = 0.0;
    let median = slopes.iter().find(|s| {
        sum += s.1;
        sum >= half
    });
    let degrees = -median.map_or(0.0, |s| s.0).atan().to_degrees();
    if degrees.abs() < 0.3 { 0.0 } else { degrees }
}

fn run<const N: usize>(model: &Model, pool: &Arc<ThreadPool>, data: NdTensor<f32, 4>) -> Result<NdTensor<f32, N>, Error> {
    let options = RunOptions::default().with_thread_pool(Some(pool.clone()));
    let out = model.run_one(data.view().into(), Some(options)).map_err(|_| Error::Engine)?;
    NdTensor::<f32, N>::try_from(out).map_err(|_| Error::Engine)
}

/// The models expect three colours: the grey page goes in alike in each.
fn three_colours(grey: &[f32], w: usize, h: usize, measures: &[(f32, f32); 3]) -> NdTensor<f32, 4> {
    let data: Vec<f32> = measures.iter().flat_map(|(mean, deviation)| grey.iter().map(move |v| (v / 255.0 - mean) / deviation)).collect();
    NdTensor::from_data([1, 3, h, w], data)
}

/// Neighbouring points where the model saw text, together.
fn blobs(map: &[f32], w: usize) -> Vec<Vec<usize>> {
    let h = map.len() / w;
    let mut seen: Vec<bool> = map.iter().map(|&p| p <= 0.3).collect();
    let (mut all, mut stack) = (vec![], vec![]);
    for i in 0..map.len() {
        if seen[i] {
            continue;
        }
        seen[i] = true;
        stack.push(i);
        let mut blob = vec![];
        while let Some(j) = stack.pop() {
            blob.push(j);
            let (x, y) = (j % w, j / w);
            let beside = [(x > 0).then(|| j - 1), (x + 1 < w).then_some(j + 1), (y > 0).then(|| j - w), (y + 1 < h).then_some(j + w)];
            for k in beside.into_iter().flatten() {
                if !seen[k] {
                    seen[k] = true;
                    stack.push(k);
                }
            }
        }
        all.push(blob);
    }
    all
}

enum Shape {
    Line(Line),
    /// Text running up or down the page, which can't be read as it is: its length.
    Upright(f32),
    Speck,
}

/// From a blob to the line of text, with its own slope: a photographed page is seldom straight.
fn line_of(blob: &[usize], map: &[f32], w: usize) -> Shape {
    let n = blob.len() as f32;
    if n < 12.0 || blob.iter().map(|&j| map[j]).sum::<f32>() / n < 0.5 {
        return Shape::Speck;
    }
    let points = || blob.iter().map(|&j| ((j % w) as f32, (j / w) as f32));
    let (mut mx, mut my) = (0.0, 0.0);
    let (mut x0, mut x1, mut y0, mut y1) = (f32::MAX, f32::MIN, f32::MAX, f32::MIN);
    for (x, y) in points() {
        (mx, my) = (mx + x / n, my + y / n);
        (x0, x1, y0, y1) = (x0.min(x), x1.max(x), y0.min(y), y1.max(y));
    }
    let (width, height) = (x1 - x0 + 1.0, y1 - y0 + 1.0);
    if height > width * 1.5 && height > 24.0 {
        return Shape::Upright(height);
    }
    let mut slope = 0.0;
    if width > 2.5 * height {
        let (mut xx, mut xy) = (0.0, 0.0);
        for (x, y) in points() {
            xx += (x - mx) * (x - mx);
            xy += (x - mx) * (y - my);
        }
        slope = (xy / xx).clamp(-0.3, 0.3);
    }
    let (mut top, mut bottom) = (f32::MAX, f32::MIN);
    for (x, y) in points() {
        let d = y - my - slope * (x - mx);
        (top, bottom) = (top.min(d), bottom.max(d));
    }
    // The model marks only the middle of the letters. The margin gives back the rest.
    let height = bottom - top + 1.0;
    let margin = width * height * 1.6 / (2.0 * (width + height));
    let x = (x0 + x1) / 2.0;
    Shape::Line(Line {
        x,
        y: my + slope * (x - mx) + (top + bottom) / 2.0,
        width: width + 2.0 * margin,
        height: height + 2.0 * margin,
        slope,
        margin,
    })
}

/// The line, levelled, at the height the model reads.
fn cut_out(page: &Page, line: &Line, w: usize) -> Vec<f32> {
    let (kx, ky) = (line.width / w as f32, line.height / HEIGHT as f32);
    let mut out = Vec::with_capacity(w * HEIGHT);
    for y in 0..HEIGHT {
        for x in 0..w {
            // Four samples a point, so thin letters keep their strokes.
            let sum: f32 = [(0.25, 0.25), (0.75, 0.25), (0.25, 0.75), (0.75, 0.75)]
                .iter()
                .map(|(i, j)| {
                    let dx = (x as f32 + i) * kx - line.width / 2.0;
                    let dy = (y as f32 + j) * ky - line.height / 2.0;
                    page.at(line.x + dx, line.y + dy + dx * line.slope)
                })
                .sum();
            out.push(sum / 4.0);
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn it_can_write_portuguese_spanish_and_english() {
        let all: Vec<&str> = CHARACTERS.lines().collect();
        assert!(all.iter().all(|c| !c.is_empty() && !c.contains('\r')));
        for c in "áàâãéêíóôõúüçñÁÀÂÃÉÊÍÓÔÕÚÜÇÑ¿¡ºª§“”–€".chars() {
            assert!(all.contains(&c.to_string().as_str()), "{c} is missing");
        }
    }

    #[test]
    fn a_doubtful_word_is_below_tesseracts_doubt_too() {
        assert!(scale(0.77) < 60.0 && scale(0.79) > 60.0);
        assert_eq!((scale(1.0), scale(0.1)), (100.0, 0.0));
    }

    #[test]
    fn a_slanted_blob_is_a_slanted_line_and_a_tall_one_is_not_a_line() {
        let (w, h) = (320, 200);
        let mut map = vec![0.0; w * h];
        for x in 40..280 {
            let y = 30 + x / 20;
            (y..y + 8).for_each(|y| map[y * w + x] = 0.9);
        }
        (70..180).for_each(|y| (10..18).for_each(|x| map[y * w + x] = 0.9));
        map[5 * w + 5] = 0.9;
        let shapes: Vec<Shape> = blobs(&map, w).iter().map(|b| line_of(b, &map, w)).collect();
        let lines: Vec<&Line> = shapes.iter().filter_map(|s| if let Shape::Line(l) = s { Some(l) } else { None }).collect();
        assert_eq!((shapes.len(), lines.len()), (3, 1));
        assert!((lines[0].slope - 0.05).abs() < 0.005, "{}", lines[0].slope);
        assert!((lines[0].x - 159.5).abs() < 1.0 && (lines[0].y - 41.5).abs() < 1.5);
        assert!(shapes.iter().any(|s| matches!(s, Shape::Upright(_))));
    }

    #[test]
    fn a_page_is_levelled_by_its_long_lines() {
        let line = |slope: f32, width: f32| Line { x: 0.0, y: 0.0, width, height: 20.0, slope, margin: 5.0 };
        // Falling to the right by 0.05 is undone by turning anticlockwise.
        let page = [line(0.05, 900.0), line(0.05, 800.0), line(-0.2, 170.0), line(0.3, 40.0)];
        assert!((levelling(&page) + 2.86).abs() < 0.05, "{}", levelling(&page));
        assert_eq!(levelling(&[line(0.002, 900.0), line(0.002, 800.0)]), 0.0);
        assert_eq!(levelling(&[line(0.1, 40.0)]), 0.0);
    }
}
