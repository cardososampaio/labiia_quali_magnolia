//! One text from what two readers saw. In each place of the page the word read
//! more surely stays, and a word both read alike is surer still. Tesseract's
//! order of columns and its paragraphs are kept wherever it saw the text.

use crate::ReadWord;
use serde::{Deserialize, Serialize};

/// A word as the interface and Tesseract's side exchange it.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Word {
    pub text: String,
    pub confidence: f32,
    /// Left, top, right and bottom, in pixels.
    #[serde(rename = "box")]
    pub bounds: [f32; 4],
}

/// Paragraphs of lines of words, in reading order.
pub type Paragraphs = Vec<Vec<Vec<Word>>>;

/// Below this, a word is more likely a stain than letters.
const ENOUGH: f32 = 60.0;
/// What a word gains when the other reader read the same in the same place.
const AGREED: f32 = 30.0;
/// Above this many lines, working out the order from the page alone is slow.
const MANY: usize = 600;

struct Seen {
    word: Word,
    /// Tesseract's place in the reading order, when it saw something here.
    order: Option<usize>,
}

fn same_place(a: &[f32; 4], b: &[f32; 4]) -> bool {
    let (w, h) = (a[2].min(b[2]) - a[0].max(b[0]), a[3].min(b[3]) - a[1].max(b[1]));
    let area = |c: &[f32; 4]| (c[2] - c[0]) * (c[3] - c[1]);
    w > 0.0 && h > 0.0 && w * h > 0.25 * area(a).min(area(b))
}

/// Whether a word is kept. One or two letters are often dirt, and have to be surer.
fn is_worth(word: &Word) -> bool {
    // One sign over and over is a border or an ornament.
    let mut signs = word.text.chars();
    if let Some(first) = signs.next()
        && word.text.chars().count() > 5
        && signs.all(|c| c == first)
    {
        return false;
    }
    let letters = word.text.chars().filter(|c| c.is_alphanumeric() || *c == '§').count();
    letters > 0 && word.confidence >= if letters < 3 { ENOUGH + 15.0 } else { ENOUGH }
}

/// Without the signs at its ends: a full stop doesn't make another word.
fn core(text: &str) -> &str {
    text.trim_matches(|c: char| !c.is_alphanumeric())
}

pub fn merge(first: Paragraphs, second: Vec<ReadWord>) -> Paragraphs {
    // Where each of Tesseract's words came from: its paragraph, in reading order.
    let mut paragraph_of = vec![];
    let mut a: Vec<Word> = vec![];
    for (p, line) in first.into_iter().enumerate().flat_map(|(p, lines)| lines.into_iter().map(move |l| (p, l))) {
        for word in line.into_iter().filter(|w| !w.text.trim().is_empty()) {
            paragraph_of.push(p);
            a.push(word);
        }
    }
    let mut b: Vec<Word> = second.into_iter().map(|w| Word { text: w.text, confidence: w.confidence, bounds: w.bounds }).collect();
    let agree = |x: &Word, y: &Word| !core(&x.text).is_empty() && core(&x.text) == core(&y.text) && same_place(&x.bounds, &y.bounds);
    let gain_a: Vec<bool> = a.iter().map(|x| b.iter().any(|y| agree(x, y))).collect();
    let gain_b: Vec<bool> = b.iter().map(|y| a.iter().any(|x| agree(x, y))).collect();
    for (word, gained) in a.iter_mut().zip(gain_a).chain(b.iter_mut().zip(gain_b)) {
        word.confidence += if gained { AGREED } else { 0.0 };
    }
    // Where Tesseract only guessed at letters, its order is a guess too.
    let mut all: Vec<Seen> = a.into_iter().enumerate().map(|(i, word)| Seen { order: is_worth(&word).then_some(i), word }).collect();
    all.extend(b.into_iter().map(|word| Seen { word, order: None }));
    // Between two readings of one place, the longer is usually the whole word.
    let weight = |s: &Seen| s.word.confidence + 1.5 * s.word.text.chars().count().min(8) as f32 - if is_worth(&s.word) { 0.0 } else { 200.0 };
    all.sort_by(|x, y| weight(y).total_cmp(&weight(x)));
    let mut kept: Vec<Seen> = vec![];
    for seen in all {
        match kept.iter_mut().find(|k| same_place(&k.word.bounds, &seen.word.bounds)) {
            Some(k) => k.order = [k.order, seen.order].into_iter().flatten().min(),
            None if is_worth(&seen.word) => kept.push(seen),
            None => {}
        }
    }
    into_paragraphs(into_lines(kept), &paragraph_of)
}

struct Row {
    words: Vec<Seen>,
    bounds: [f32; 4],
    order: Option<usize>,
}

fn height(b: &[f32; 4]) -> f32 {
    b[3] - b[1]
}

/// Words one after the other at the same height, in one line.
fn into_lines(mut words: Vec<Seen>) -> Vec<Row> {
    words.sort_by(|a, b| a.word.bounds[0].total_cmp(&b.word.bounds[0]));
    let mut rows: Vec<Vec<Seen>> = vec![];
    for seen in words {
        let b = seen.word.bounds;
        let fits = |row: &Vec<Seen>| {
            let l = &row[row.len() - 1].word.bounds;
            let (small, large) = (height(l).min(height(&b)), height(l).max(height(&b)));
            let gap = b[0] - l[2];
            // Letters with tails and without them differ in height within a line.
            let shared = l[3].min(b[3]) - l[1].max(b[1]);
            shared > 0.5 * small && large < 3.0 * small && gap < 2.0 * large && gap > -large
        };
        match rows.iter_mut().find(|r| fits(r)) {
            Some(row) => row.push(seen),
            None => rows.push(vec![seen]),
        }
    }
    let rows: Vec<Row> = rows
        .into_iter()
        .map(|words| {
            let bounds = words.iter().fold([f32::MAX, f32::MAX, f32::MIN, f32::MIN], |c, s| {
                let k = s.word.bounds;
                [c[0].min(k[0]), c[1].min(k[1]), c[2].max(k[2]), c[3].max(k[3])]
            });
            let order = words.iter().filter_map(|s| s.order).min();
            Row { words, bounds, order }
        })
        .collect();
    // When Tesseract read little of the page, its order is no guide: on a
    // stained page it takes two columns for one.
    let words = rows.iter().flat_map(|r| &r.words);
    let (seen, all) = words.fold((0, 0), |(seen, all), w| (seen + usize::from(w.order.is_some()), all + 1));
    let order = if seen * 3 < all * 2 && rows.len() <= MANY { order_on_page(&rows) } else { order_of_first(&rows) };
    let mut rows: Vec<Option<Row>> = rows.into_iter().map(Some).collect();
    order.into_iter().filter_map(|i| rows[i].take()).collect()
}

/// Tesseract's order, with each line it didn't see after the one above it.
fn order_of_first(rows: &[Row]) -> Vec<usize> {
    let key = |r: &Row| {
        if let Some(o) = r.order {
            return (o as f32, 0.0, r.bounds[0]);
        }
        let b = r.bounds;
        let above = rows
            .iter()
            .filter(|k| k.order.is_some() && k.bounds[1] < b[1] && k.bounds[0] < b[2] && b[0] < k.bounds[2])
            .max_by(|x, y| x.bounds[1].total_cmp(&y.bounds[1]));
        (above.and_then(|a| a.order).map_or(-0.5, |o| o as f32 + 0.5), b[1], b[0])
    };
    let mut order: Vec<_> = rows.iter().map(key).zip(0..).collect();
    order.sort_by(|(a, _), (b, _)| a.0.total_cmp(&b.0).then(a.1.total_cmp(&b.1)).then(a.2.total_cmp(&b.2)));
    order.into_iter().map(|(_, i)| i).collect()
}

/// By place, column by column: a line comes before the one below it, and the
/// left column before the right one, unless a line crossing both (a title)
/// lies between them.
fn order_on_page(rows: &[Row]) -> Vec<usize> {
    let c: Vec<[f32; 4]> = rows.iter().map(|r| r.bounds).collect();
    let middle = |i: usize| (c[i][1] + c[i][3]) / 2.0;
    let together = |i: usize, j: usize| {
        let slack = 0.3 * height(&c[i]).min(height(&c[j]));
        c[i][0].max(c[j][0]) + slack < c[i][2].min(c[j][2])
    };
    let before = |i: usize, j: usize| {
        if together(i, j) {
            return middle(i) < middle(j);
        }
        let (high, low) = (middle(i).min(middle(j)), middle(i).max(middle(j)));
        c[i][0] < c[j][0] && !(0..c.len()).any(|k| middle(k) > high && middle(k) < low && together(k, i) && together(k, j))
    };
    let mut left: Vec<usize> = (0..c.len()).collect();
    left.sort_by(|&a, &b| middle(a).total_cmp(&middle(b)).then(c[a][0].total_cmp(&c[b][0])));
    let n = c.len();
    let mut waits: Vec<Vec<bool>> = vec![vec![false; n]; n];
    for i in 0..n {
        for j in 0..n {
            waits[j][i] = i != j && before(i, j);
        }
    }
    let mut out = vec![];
    while !left.is_empty() {
        // Should the rules ever go round in a circle, the highest line goes next.
        let at = left.iter().position(|&j| !left.iter().any(|&i| waits[j][i])).unwrap_or(0);
        out.push(left.remove(at));
    }
    out
}

/// A new paragraph where Tesseract started one; for lines it didn't see, where
/// the space between lines grows or the column changes.
fn into_paragraphs(rows: Vec<Row>, paragraph_of: &[usize]) -> Paragraphs {
    let mut out: Paragraphs = vec![];
    let mut last: Option<([f32; 4], Option<usize>)> = None;
    for row in rows {
        let own = row.order.and_then(|o| paragraph_of.get(o).copied());
        let b = row.bounds;
        let follows = last.is_some_and(|(above, theirs)| match (theirs, own) {
            (Some(x), Some(y)) => x == y,
            _ => {
                let tall = height(&above).max(height(&b));
                b[1] > above[1] && b[1] - above[3] < 0.8 * tall && b[0] < above[2] && above[0] < b[2] && height(&above).min(height(&b)) > 0.6 * tall
            }
        });
        let line = row
            .words
            .into_iter()
            .map(|s| Word { confidence: s.word.confidence.clamp(0.0, 100.0).round(), ..s.word })
            .collect();
        match out.last_mut() {
            Some(paragraph) if follows => paragraph.push(line),
            _ => out.push(vec![line]),
        }
        last = Some((b, own));
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn word(text: &str, confidence: f32, x: f32, y: f32) -> Word {
        Word { text: text.into(), confidence, bounds: [x, y, x + 10.0 * text.chars().count() as f32, y + 20.0] }
    }
    fn read(text: &str, confidence: f32, x: f32, y: f32) -> ReadWord {
        let w = word(text, confidence, x, y);
        ReadWord { text: w.text, confidence, bounds: w.bounds, ends_line: false }
    }
    fn text(p: &Paragraphs) -> String {
        p.iter()
            .map(|lines| lines.iter().map(|l| l.iter().map(|w| w.text.as_str()).collect::<Vec<_>>().join(" ")).collect::<Vec<_>>().join(" / "))
            .collect::<Vec<_>>()
            .join(" ¶ ")
    }

    #[test]
    fn in_each_place_the_surer_word_stays() {
        let first = vec![vec![vec![word("esco1a", 40.0, 0.0, 0.0), word("pública", 95.0, 70.0, 0.0)]]];
        let merged = merge(first, vec![read("escola", 90.0, 0.0, 0.0), read("publica", 70.0, 70.0, 0.0)]);
        assert_eq!(text(&merged), "escola pública");
    }

    #[test]
    fn a_word_both_read_is_kept_even_when_each_doubted_it() {
        let merged = merge(vec![vec![vec![word("greve,", 45.0, 0.0, 0.0)]]], vec![read("greve", 40.0, 0.0, 0.0)]);
        assert_eq!(text(&merged), "greve,");
        assert_eq!(merged[0][0][0].confidence, 75.0);
    }

    #[test]
    fn a_line_only_the_second_reader_saw_goes_below_the_one_above_it() {
        let first = vec![vec![vec![word("primeira", 95.0, 0.0, 0.0)], vec![word("terceira", 95.0, 0.0, 50.0)]]];
        let merged = merge(first, vec![read("segunda", 95.0, 0.0, 25.0)]);
        assert_eq!(text(&merged), "primeira / segunda / terceira");
    }

    #[test]
    fn tesseracts_columns_and_paragraphs_are_kept() {
        let first = vec![
            vec![vec![word("esquerda", 95.0, 0.0, 0.0)], vec![word("embaixo", 95.0, 0.0, 25.0)]],
            vec![vec![word("direita", 95.0, 300.0, 0.0)]],
        ];
        let second = vec![read("esquerda", 90.0, 0.0, 0.0), read("direita", 90.0, 300.0, 0.0), read("embaixo", 90.0, 0.0, 25.0)];
        assert_eq!(text(&merge(first, second)), "esquerda / embaixo ¶ direita");
    }

    #[test]
    fn a_page_tesseract_saw_nothing_of_is_read_by_columns() {
        let second = vec![
            read("título que atravessa toda página", 95.0, 0.0, 0.0),
            read("direita", 95.0, 250.0, 60.0),
            read("esquerda", 95.0, 0.0, 60.0),
            read("embaixo", 95.0, 0.0, 85.0),
        ];
        assert_eq!(text(&merge(vec![], second)), "título que atravessa toda página ¶ esquerda / embaixo ¶ direita");
    }

    #[test]
    fn an_order_tesseract_guessed_from_stains_is_not_followed() {
        // It took two columns for one and read letters into the stains.
        let first = vec![vec![
            vec![word("xq", 20.0, 0.0, 0.0), word("vv", 20.0, 300.0, 0.0)],
            vec![word("zk", 20.0, 0.0, 25.0), word("ww", 20.0, 300.0, 25.0)],
        ]];
        let second = vec![read("um", 95.0, 0.0, 0.0), read("três", 95.0, 300.0, 0.0), read("dois", 95.0, 0.0, 25.0), read("quatro", 95.0, 300.0, 25.0)];
        assert_eq!(text(&merge(first, second)), "um / dois ¶ três / quatro");
    }

    #[test]
    fn stains_are_not_words() {
        assert!(merge(vec![vec![vec![word("—", 90.0, 0.0, 0.0), word("il", 70.0, 50.0, 0.0)]]], vec![read("xkq", 30.0, 100.0, 0.0), read("WWWWWWWW", 95.0, 200.0, 0.0)]).is_empty());
    }
}
