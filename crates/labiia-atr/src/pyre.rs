//! Python `re` patterns written for `fancy-regex`, with Python's meaning.
//!
//! `translate` rewrites the small part of Python's pattern syntax the skill's
//! scripts use:
//! - `\w` becomes `[\p{L}\p{N}_]` (Python: `str.isalnum()` or `_`; Rust's
//!   `\w` also takes combining marks and leaves out `No`, such as `²`);
//! - `\s` becomes `[\s\x1C-\x1F]` (Python: `str.isspace()`);
//! - `\d` becomes `\p{Nd}`;
//! - `\b` becomes look-arounds over that word class;
//! - `^` (no MULTILINE) becomes `\A`, and `$` becomes `(?=\n?\z)`, because
//!   Python's `$` also matches before a line break that ends the text;
//! - under IGNORECASE each letter becomes the class of characters Python
//!   matches with it: those whose simple lower case is the letter's, plus
//!   the extra pairs of Python's `re._casefix` (`i`/`ı`, `s`/`ſ`, Greek
//!   symbol forms and others). So `i` also matches `İ` and `ı`, `s` also
//!   `ſ` and `k` also the Kelvin sign, which `(?i)` does not do the same way.

use std::collections::HashMap;
use std::sync::LazyLock;

/// Python's `\w` in `str` patterns: `str.isalnum()` or `_`.
pub const W: &str = r"\p{L}\p{N}_";
/// Python's `\s` in `str` patterns: `str.isspace()`.
pub const S: &str = r"\s\x1C-\x1F";

/// `re._casefix._EXTRA_CASES`: lower-case letters Python's IGNORECASE also
/// matches with other lower-case letters.
const EXTRA_CASES: &[(u32, &[u32])] = &[
    (0x69, &[0x131]),
    (0x73, &[0x17f]),
    (0xb5, &[0x3bc]),
    (0x131, &[0x69]),
    (0x17f, &[0x73]),
    (0x345, &[0x3b9, 0x1fbe]),
    (0x390, &[0x1fd3]),
    (0x3b0, &[0x1fe3]),
    (0x3b2, &[0x3d0]),
    (0x3b5, &[0x3f5]),
    (0x3b8, &[0x3d1]),
    (0x3b9, &[0x345, 0x1fbe]),
    (0x3ba, &[0x3f0]),
    (0x3bc, &[0xb5]),
    (0x3c0, &[0x3d6]),
    (0x3c1, &[0x3f1]),
    (0x3c2, &[0x3c3]),
    (0x3c3, &[0x3c2]),
    (0x3c6, &[0x3d5]),
    (0x3d0, &[0x3b2]),
    (0x3d1, &[0x3b8]),
    (0x3d5, &[0x3c6]),
    (0x3d6, &[0x3c0]),
    (0x3f0, &[0x3ba]),
    (0x3f1, &[0x3c1]),
    (0x3f5, &[0x3b5]),
    (0x432, &[0x1c80]),
    (0x434, &[0x1c81]),
    (0x43e, &[0x1c82]),
    (0x441, &[0x1c83]),
    (0x442, &[0x1c84, 0x1c85]),
    (0x44a, &[0x1c86]),
    (0x463, &[0x1c87]),
    (0x1c80, &[0x432]),
    (0x1c81, &[0x434]),
    (0x1c82, &[0x43e]),
    (0x1c83, &[0x441]),
    (0x1c84, &[0x442, 0x1c85]),
    (0x1c85, &[0x442, 0x1c84]),
    (0x1c86, &[0x44a]),
    (0x1c87, &[0x463]),
    (0x1c88, &[0xa64b]),
    (0x1e61, &[0x1e9b]),
    (0x1e9b, &[0x1e61]),
    (0x1fbe, &[0x345, 0x3b9]),
    (0x1fd3, &[0x390]),
    (0x1fe3, &[0x3b0]),
    (0xa64b, &[0x1c88]),
    (0xfb05, &[0xfb06]),
    (0xfb06, &[0xfb05]),
];

/// The simple lower-case mapping (`İ` gives `i`, its first code point).
fn simple_lower(c: char) -> char {
    c.to_lowercase().next().unwrap_or(c)
}

/// The simple upper-case mapping, where it is one code point.
fn simple_upper(c: char) -> char {
    let mut it = c.to_uppercase();
    match (it.next(), it.next()) {
        (Some(u), None) => u,
        _ => c,
    }
}

/// Every character whose simple lower case is another character, by that
/// lower case. Cased characters all lie in the first two planes.
static BY_LOWER: LazyLock<HashMap<char, Vec<char>>> = LazyLock::new(|| {
    let mut map: HashMap<char, Vec<char>> = HashMap::new();
    for c in (0..0x20000u32).filter_map(char::from_u32) {
        let lower = simple_lower(c);
        if lower != c {
            map.entry(lower).or_default().push(c);
        }
    }
    map
});

/// The characters Python's IGNORECASE matches with `c`: `c` alone when it
/// has no case; otherwise every character whose simple lower case is the
/// lower case of `c` or one of its extra pairs.
pub fn ignorecase_variants(c: char) -> Vec<char> {
    let lower = simple_lower(c);
    if lower == c && simple_upper(c) == c {
        return vec![c];
    }
    let mut keys = vec![lower];
    if let Some((_, extra)) = EXTRA_CASES.iter().find(|(k, _)| *k == lower as u32) {
        keys.extend(extra.iter().filter_map(|u| char::from_u32(*u)));
    }
    let mut out = Vec::new();
    for key in keys {
        let mut push = |ch: char| {
            if !out.contains(&ch) {
                out.push(ch);
            }
        };
        if simple_lower(key) == key {
            push(key);
        }
        for ch in BY_LOWER.get(&key).into_iter().flatten() {
            push(*ch);
        }
    }
    out
}

/// Whether `c` is a word character for Python's `\w`.
pub fn is_word(c: char) -> bool {
    c == '_' || c.is_numeric() || is_letter(c)
}

/// `\p{L}`: the letter categories Python's `str.isalpha` takes.
fn is_letter(c: char) -> bool {
    static LETTER: LazyLock<fancy_regex::Regex> =
        LazyLock::new(|| fancy_regex::Regex::new(r"\A\p{L}\z").expect("valid pattern"));
    if c.is_ascii() {
        return c.is_ascii_alphabetic();
    }
    // A pattern without look-arounds runs on the `regex` engine, which
    // never fails.
    LETTER.is_match(c.encode_utf8(&mut [0; 4])).unwrap_or(false)
}

/// Python's `re.search(rf"(?<!\w){re.escape(name)}(?!\w)", line, re.IGNORECASE)`.
pub fn contains_name(line: &str, name: &str) -> bool {
    let wanted: Vec<Vec<char>> = name.chars().map(ignorecase_variants).collect();
    let chars: Vec<char> = line.chars().collect();
    if wanted.len() > chars.len() {
        return false;
    }
    (0..=chars.len() - wanted.len()).any(|start| {
        let end = start + wanted.len();
        (start == 0 || !is_word(chars[start - 1]))
            && (end == chars.len() || !is_word(chars[end]))
            && wanted.iter().zip(&chars[start..end]).all(|(set, c)| set.contains(c))
    })
}

const META: &str = r"\.+*?()|[]{}^$#&-~";

fn escaped(c: char) -> String {
    if META.contains(c) { format!("\\{c}") } else { c.to_string() }
}

fn literal(c: char, ignorecase: bool) -> String {
    if !ignorecase {
        return escaped(c);
    }
    match ignorecase_variants(c).as_slice() {
        [one] => escaped(*one),
        many => format!("[{}]", many.iter().map(|c| escaped(*c)).collect::<String>()),
    }
}

const BOUNDARY: &str = r"(?:(?<=[\p{L}\p{N}_])(?![\p{L}\p{N}_])|(?<![\p{L}\p{N}_])(?=[\p{L}\p{N}_]))";

fn escape_outside(e: char, ignorecase: bool) -> String {
    match e {
        'b' => BOUNDARY.to_string(),
        'w' => format!("[{W}]"),
        'W' => format!("[^{W}]"),
        's' => format!("[{S}]"),
        'S' => format!("[^{S}]"),
        'd' => r"\p{Nd}".to_string(),
        'D' => r"\P{Nd}".to_string(),
        e if e.is_ascii_alphanumeric() => panic!("escape \\{e} is not supported"),
        e => literal(e, ignorecase),
    }
}

/// One item of a class: its text and the character it stands for, when it
/// is a single character (so it can start a range).
fn class_item(chars: &[char], i: &mut usize, ignorecase: bool) -> (String, Option<char>) {
    let c = chars[*i];
    *i += 1;
    if c != '\\' {
        return (literal_in_class(c, ignorecase), Some(c));
    }
    let e = chars[*i];
    *i += 1;
    match e {
        'w' => (W.to_string(), None),
        's' => (S.to_string(), None),
        'd' => (r"\p{Nd}".to_string(), None),
        e if e.is_ascii_alphanumeric() => panic!("escape \\{e} is not supported in a class"),
        e => (literal_in_class(e, ignorecase), Some(e)),
    }
}

fn literal_in_class(c: char, ignorecase: bool) -> String {
    if ignorecase {
        ignorecase_variants(c).into_iter().map(escaped).collect()
    } else {
        escaped(c)
    }
}

/// A class `[...]` starting at `chars[start]`; returns its text and the
/// position after it.
fn class(chars: &[char], start: usize, ignorecase: bool) -> (String, usize) {
    let mut i = start + 1;
    let mut out = String::from("[");
    if chars.get(i) == Some(&'^') {
        out.push('^');
        i += 1;
    }
    let mut first = true;
    loop {
        let c = *chars.get(i).expect("class is closed");
        if c == ']' && !first {
            out.push(']');
            return (out, i + 1);
        }
        first = false;
        let (text, single) = class_item(chars, &mut i, ignorecase);
        let is_range = chars.get(i) == Some(&'-') && chars.get(i + 1).is_some_and(|n| *n != ']');
        match (single, is_range) {
            (Some(lo), true) => {
                i += 1;
                let (_, hi) = class_item(chars, &mut i, false);
                let hi = hi.expect("range ends in a character");
                if ignorecase {
                    assert!((hi as u32) - (lo as u32) < 512, "range too wide for IGNORECASE");
                    for c in (lo as u32..=hi as u32).filter_map(char::from_u32) {
                        out.push_str(&literal_in_class(c, true));
                    }
                } else {
                    out.push_str(&format!("{}-{}", escaped(lo), escaped(hi)));
                }
            }
            _ => out.push_str(&text),
        }
    }
}

/// A Python pattern (the subset described in the module comment) as a
/// `fancy-regex` pattern with the same matches. Panics on syntax outside
/// that subset: the patterns are the scripts' own constants.
pub fn translate(pattern: &str, ignorecase: bool) -> String {
    let chars: Vec<char> = pattern.chars().collect();
    let mut out = String::new();
    let mut i = 0;
    while i < chars.len() {
        let c = chars[i];
        match c {
            '\\' => {
                out.push_str(&escape_outside(chars[i + 1], ignorecase));
                i += 2;
                continue;
            }
            '[' => {
                let (text, next) = class(&chars, i, ignorecase);
                out.push_str(&text);
                i = next;
                continue;
            }
            '(' if chars.get(i + 1) == Some(&'?') => {
                // `(?:`, `(?=`, `(?!`, `(?<=`, `(?<!`: copied as they are.
                out.push_str("(?");
                i += 2;
                while let Some(&k) = chars.get(i) {
                    out.push(k);
                    i += 1;
                    if matches!(k, ':' | '=' | '!') {
                        break;
                    }
                }
                continue;
            }
            '{' => {
                // A quantifier: copied up to its closing brace.
                while let Some(&k) = chars.get(i) {
                    out.push(k);
                    i += 1;
                    if k == '}' {
                        break;
                    }
                }
                continue;
            }
            '(' | ')' | '|' | '?' | '*' | '+' | '.' => out.push(c),
            '^' => out.push_str(r"\A"),
            '$' => out.push_str(r"(?=\n?\z)"),
            c => out.push_str(&literal(c, ignorecase)),
        }
        i += 1;
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn matches(py: &str, ignorecase: bool, text: &str) -> Vec<String> {
        let re = fancy_regex::Regex::new(&translate(py, ignorecase)).unwrap();
        re.find_iter(text).map(|m| m.unwrap().as_str().to_string()).collect()
    }

    #[test]
    fn ignorecase_matches_what_python_matches() {
        assert_eq!(matches("is", true, "IS İſ ıs iß"), ["IS", "İſ", "ıs"]);
        assert_eq!(matches("k", true, "kK\u{212A}"), ["k", "K", "\u{212A}"]);
        assert_eq!(matches("não", true, "NÃO Não nao"), ["NÃO", "Não"]);
        assert_eq!(matches("[ée]s", true, "ÉS Es"), ["ÉS", "Es"]);
        assert_eq!(matches("σ", true, "Σσς"), ["Σ", "σ", "ς"]);
    }

    #[test]
    fn word_boundaries_use_python_word_characters() {
        assert_eq!(matches(r"\bab\b", false, "ab a\u{301}ab ab² _ab"), ["ab", "ab"]);
        // A boundary before a character that is not a word character.
        assert_eq!(matches(r"\b\.x", false, ".x a.x"), [".x"]);
    }

    #[test]
    fn end_of_text_also_matches_before_a_final_line_break() {
        assert_eq!(matches(r"B\.$", false, "Fulano B.\n"), ["B."]);
        assert_eq!(matches(r"B\.$", false, "Fulano B.\n\n"), Vec::<String>::new());
        assert_eq!(matches(r"^[\s#>*\-|\d.]+", false, "## 1. Ana\n"), ["## 1. "]);
    }

    #[test]
    fn classes_keep_ranges_escapes_and_negation() {
        assert_eq!(matches(r"[\w.+-]+@", false, "a.b+c-d@ x"), ["a.b+c-d@"]);
        assert_eq!(matches(r"(?<![\w/])@[A-Za-z0-9_.]{3,}", false, "a@abc /@abc @ab_c"), ["@ab_c"]);
        assert_eq!(matches(r"[^a]", false, "ab"), ["b"]);
    }

    #[test]
    fn names_are_found_whole_and_without_regard_to_case() {
        assert!(contains_name("Segundo BELTRANA, não.", "Beltrana"));
        assert!(contains_name("disse İris.", "iris"));
        assert!(!contains_name("Beltranas", "Beltrana"));
        assert!(!contains_name("x_Beltrana", "Beltrana"));
        assert!(contains_name("(a.b) c", "a.b"));
    }
}
