//! Python's text and value rules, for the rewritten scripts to give the
//! same results: what counts as whitespace and as a line, how `str()` and
//! `repr()` write a value, Python truthiness and equality of dictionary keys,
//! `int()` conversions, sorting, and `json.dumps` output.

use fancy_regex::Regex;
use serde_json::Value;
use std::cmp::Ordering;
use std::collections::HashSet;
use std::sync::LazyLock;

/// Python's `str.isspace`: Unicode White_Space plus the four information
/// separators U+001C to U+001F.
pub fn is_py_space(c: char) -> bool {
    c.is_whitespace() || ('\u{1c}'..='\u{1f}').contains(&c)
}

/// `str.strip()`.
pub fn py_strip(value: &str) -> &str {
    value.trim_matches(is_py_space)
}

/// Python's `str.splitlines()`: lines without their ends; no last empty line.
pub fn py_splitlines(text: &str) -> Vec<&str> {
    let mut lines = Vec::new();
    let mut start = 0;
    let mut chars = text.char_indices().peekable();
    while let Some((i, c)) = chars.next() {
        let end = match c {
            '\r' => {
                if let Some(&(_, '\n')) = chars.peek() {
                    chars.next();
                    i + 2
                } else {
                    i + 1
                }
            }
            '\n' | '\u{b}' | '\u{c}' | '\u{1c}' | '\u{1d}' | '\u{1e}' | '\u{85}' | '\u{2028}'
            | '\u{2029}' => i + c.len_utf8(),
            _ => continue,
        };
        lines.push(&text[start..i]);
        start = end;
    }
    if start < text.len() {
        lines.push(&text[start..]);
    }
    lines
}

/// `bytes.decode("utf-8-sig")`: strict UTF-8, a leading BOM removed.
pub fn decode_utf8_sig(raw: &[u8]) -> Option<String> {
    let raw = raw.strip_prefix(b"\xEF\xBB\xBF").unwrap_or(raw);
    String::from_utf8(raw.to_vec()).ok()
}

/// Text read in Python's text mode (`Path.read_text`): `\r\n` and a lone
/// `\r` become `\n`.
pub fn universal_newlines(text: String) -> String {
    if text.contains('\r') { text.replace("\r\n", "\n").replace('\r', "\n") } else { text }
}

/// Python's `round(value, 3)`: the nearest value with three decimals, ties
/// to even on the exact binary value.
pub fn round3(value: f64) -> f64 {
    round_to(value, 3)
}

/// Python's `round(value, digits)`, decided on the exact binary value.
pub fn round_to(value: f64, digits: usize) -> f64 {
    format!("{value:.digits$}").parse().unwrap_or(value)
}

/// `str.rstrip()`.
pub fn py_rstrip(value: &str) -> &str {
    value.trim_end_matches(is_py_space)
}

/// `str.split()` with no arguments: the runs of non-space characters.
pub fn py_split(value: &str) -> Vec<&str> {
    value.split(is_py_space).filter(|p| !p.is_empty()).collect()
}

/// The first `n` characters (code points), as Python's `text[:n]`.
pub fn take_chars(text: &str, n: usize) -> &str {
    match text.char_indices().nth(n) {
        Some((i, _)) => &text[..i],
        None => text,
    }
}

/// The script stopped with an exception (a value of a type its code does not
/// expect, or a file it cannot decode). The reason is short and carries no
/// file content.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Crash(pub &'static str);

/// A value of an unexpected type in a record.
pub const BAD_VALUE: Crash = Crash("valor de tipo inesperado no registro");

/// Python truthiness of a JSON value.
pub fn truthy(v: &Value) -> bool {
    match v {
        Value::Null => false,
        Value::Bool(b) => *b,
        Value::Number(n) => n.as_f64().is_some_and(|f| f != 0.0),
        Value::String(s) => !s.is_empty(),
        Value::Array(a) => !a.is_empty(),
        Value::Object(o) => !o.is_empty(),
    }
}

/// `float.__repr__`: the shortest digits that read back the same value, in
/// fixed notation for exponents from -4 to 15 and scientific otherwise.
pub fn float_repr(v: f64) -> String {
    if v.is_nan() {
        return "nan".into();
    }
    if v.is_infinite() {
        return if v > 0.0 { "inf".into() } else { "-inf".into() };
    }
    if v == 0.0 {
        return if v.is_sign_negative() { "-0.0".into() } else { "0.0".into() };
    }
    let sci = format!("{:e}", v.abs());
    let (mantissa, exp) = sci.split_once('e').unwrap_or((&sci, "0"));
    let exp: i32 = exp.parse().unwrap_or(0);
    let digits: String = mantissa.chars().filter(char::is_ascii_digit).collect();
    let sign = if v < 0.0 { "-" } else { "" };
    if (-4..16).contains(&exp) {
        let body = if exp < 0 {
            format!("0.{}{}", "0".repeat((-exp - 1) as usize), digits)
        } else {
            let point = exp as usize + 1;
            if digits.len() <= point {
                format!("{}{}.0", digits, "0".repeat(point - digits.len()))
            } else {
                format!("{}.{}", &digits[..point], &digits[point..])
            }
        };
        format!("{sign}{body}")
    } else {
        let rest = &digits[1..];
        let mantissa = if rest.is_empty() { digits[..1].to_string() } else { format!("{}.{}", &digits[..1], rest) };
        let exp_sign = if exp < 0 { '-' } else { '+' };
        format!("{sign}{mantissa}e{exp_sign}{:02}", exp.abs())
    }
}

fn number_str(n: &serde_json::Number) -> String {
    if n.is_f64() {
        float_repr(n.as_f64().unwrap_or(0.0))
    } else {
        n.to_string()
    }
}

/// Characters `repr()` writes as an escape: the non-printable ones.
fn non_printable(c: char) -> bool {
    if c == ' ' {
        return false;
    }
    let u = c as u32;
    c.is_control()
        || c.is_whitespace()
        || matches!(
            u,
            0xAD | 0x600..=0x605 | 0x61C | 0x6DD | 0x70F | 0x890..=0x891 | 0x8E2 | 0x180E
                | 0x200B..=0x200F | 0x202A..=0x202E | 0x2060..=0x2064 | 0x2066..=0x206F
                | 0xD800..=0xDFFF | 0xE000..=0xF8FF | 0xFEFF | 0xFFF9..=0xFFFB | 0x110BD | 0x110CD
                | 0x13430..=0x1343F | 0x1BCA0..=0x1BCA3 | 0x1D173..=0x1D17A | 0xE0001
                | 0xE0020..=0xE007F | 0xF0000..=0x10FFFF
        )
}

/// `repr()` of a string.
pub fn str_repr(s: &str) -> String {
    let quote = if s.contains('\'') && !s.contains('"') { '"' } else { '\'' };
    let mut out = String::with_capacity(s.len() + 2);
    out.push(quote);
    for c in s.chars() {
        match c {
            '\\' => out.push_str("\\\\"),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            c if c == quote => {
                out.push('\\');
                out.push(c);
            }
            c if non_printable(c) => {
                let u = c as u32;
                if u < 0x100 {
                    out.push_str(&format!("\\x{u:02x}"));
                } else if u < 0x10000 {
                    out.push_str(&format!("\\u{u:04x}"));
                } else {
                    out.push_str(&format!("\\U{u:08x}"));
                }
            }
            c => out.push(c),
        }
    }
    out.push(quote);
    out
}

/// `repr()` of a JSON value as Python holds it.
pub fn py_repr(v: &Value) -> String {
    match v {
        Value::String(s) => str_repr(s),
        Value::Array(items) => format!("[{}]", items.iter().map(py_repr).collect::<Vec<_>>().join(", ")),
        Value::Object(map) => format!(
            "{{{}}}",
            map.iter().map(|(k, v)| format!("{}: {}", str_repr(k), py_repr(v))).collect::<Vec<_>>().join(", ")
        ),
        other => py_str(other),
    }
}

/// `str()` of a JSON value as Python holds it.
pub fn py_str(v: &Value) -> String {
    match v {
        Value::Null => "None".into(),
        Value::Bool(true) => "True".into(),
        Value::Bool(false) => "False".into(),
        Value::Number(n) => number_str(n),
        Value::String(s) => s.clone(),
        other => py_repr(other),
    }
}

/// `str(value or "")`.
pub fn str_or_empty(v: &Value) -> String {
    if truthy(v) { py_str(v) } else { String::new() }
}

/// A value as a key of a Python dictionary or set: values that compare equal
/// in Python (`1`, `1.0`, `True`) are the same key. Lists and objects cannot
/// be keys (`TypeError: unhashable type`).
#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub enum Key {
    Str(String),
    Int(i128),
    Float(u64),
    None,
}

impl Key {
    pub fn of(v: &Value) -> Result<Key, Crash> {
        Ok(match v {
            Value::Null => Key::None,
            Value::Bool(b) => Key::Int(i128::from(*b)),
            Value::String(s) => Key::Str(s.clone()),
            Value::Number(n) => {
                if let Some(i) = n.as_i64() {
                    Key::Int(i128::from(i))
                } else if let Some(u) = n.as_u64() {
                    Key::Int(i128::from(u))
                } else {
                    let f = n.as_f64().unwrap_or(0.0);
                    if f.is_finite() && f.fract() == 0.0 && f.abs() < 1e38 {
                        Key::Int(f as i128)
                    } else {
                        Key::Float(f.to_bits())
                    }
                }
            }
            Value::Array(_) | Value::Object(_) => return Err(BAD_VALUE),
        })
    }

    pub fn as_str(&self) -> Option<&str> {
        match self {
            Key::Str(s) => Some(s),
            _ => None,
        }
    }
}

/// `value in mapping` / `mapping.get(value)` for a dictionary with string
/// keys: only an equal string is found; a list or object is an error.
pub fn lookup<'a>(map: &'a serde_json::Map<String, Value>, v: &Value) -> Result<Option<&'a Value>, Crash> {
    Ok(match Key::of(v)? {
        Key::Str(s) => map.get(&s),
        _ => None,
    })
}

/// A Python set: each element once, by Python equality, keeping the first
/// value seen.
#[derive(Clone, Debug, Default)]
pub struct PySet {
    keys: HashSet<Key>,
    items: Vec<(Key, Value)>,
}

impl PySet {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn from_values(values: impl IntoIterator<Item = Value>) -> Result<Self, Crash> {
        let mut set = PySet::new();
        for v in values {
            set.insert(v)?;
        }
        Ok(set)
    }

    pub fn insert(&mut self, v: Value) -> Result<(), Crash> {
        let key = Key::of(&v)?;
        if self.keys.insert(key.clone()) {
            self.items.push((key, v));
        }
        Ok(())
    }

    pub fn contains_key(&self, key: &Key) -> bool {
        self.keys.contains(key)
    }

    pub fn union_with(&mut self, other: &PySet) {
        for (key, v) in &other.items {
            if self.keys.insert(key.clone()) {
                self.items.push((key.clone(), v.clone()));
            }
        }
    }

    pub fn difference(&self, other: &PySet) -> PySet {
        let mut out = PySet::new();
        for (key, v) in &self.items {
            if !other.keys.contains(key) {
                out.keys.insert(key.clone());
                out.items.push((key.clone(), v.clone()));
            }
        }
        out
    }

    pub fn same_elements(&self, other: &PySet) -> bool {
        self.keys == other.keys
    }

    pub fn values(&self) -> impl Iterator<Item = &Value> {
        self.items.iter().map(|(_, v)| v)
    }

    pub fn keys(&self) -> impl Iterator<Item = &Key> {
        self.items.iter().map(|(k, _)| k)
    }
}

/// `for x in (value or [])`: the elements a Python loop sees. A string gives
/// its characters and an object its keys; a true number or `True` cannot be
/// iterated.
pub fn iter_or_empty(v: &Value) -> Result<Vec<Value>, Crash> {
    if !truthy(v) {
        return Ok(Vec::new());
    }
    match v {
        Value::Array(items) => Ok(items.clone()),
        Value::String(s) => Ok(s.chars().map(|c| Value::String(c.to_string())).collect()),
        Value::Object(map) => Ok(map.keys().map(|k| Value::String(k.clone())).collect()),
        _ => Err(BAD_VALUE),
    }
}

enum SortClass {
    Str,
    Num,
}

fn sort_class(v: &Value) -> Option<SortClass> {
    match v {
        Value::String(_) => Some(SortClass::Str),
        Value::Number(_) | Value::Bool(_) => Some(SortClass::Num),
        _ => None,
    }
}

fn num_cmp(a: &Value, b: &Value) -> Ordering {
    let int = |v: &Value| match v {
        Value::Bool(b) => Some(i128::from(*b)),
        Value::Number(n) => n.as_i64().map(i128::from).or_else(|| n.as_u64().map(i128::from)),
        _ => None,
    };
    let float = |v: &Value| match v {
        Value::Bool(b) => f64::from(u8::from(*b)),
        Value::Number(n) => n.as_f64().unwrap_or(0.0),
        _ => 0.0,
    };
    match (int(a), int(b)) {
        (Some(x), Some(y)) => x.cmp(&y),
        _ => float(a).partial_cmp(&float(b)).unwrap_or(Ordering::Equal),
    }
}

/// `sorted(values)`: strings by code point, numbers by value. With two or
/// more values, a mix of strings and numbers, `None`, a list or an object
/// cannot be ordered (`TypeError`).
pub fn py_sorted(mut values: Vec<Value>) -> Result<Vec<Value>, Crash> {
    if values.len() < 2 {
        return Ok(values);
    }
    let classes: Vec<_> = values.iter().map(sort_class).collect();
    if classes.iter().all(|c| matches!(c, Some(SortClass::Str))) {
        values.sort_by(|a, b| a.as_str().cmp(&b.as_str()));
    } else if classes.iter().all(|c| matches!(c, Some(SortClass::Num))) {
        values.sort_by(num_cmp);
    } else {
        return Err(BAD_VALUE);
    }
    Ok(values)
}

static ND: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"\A\p{Nd}\z").expect("valid pattern"));

fn is_nd(c: char) -> bool {
    c.is_ascii_digit() || (!c.is_ascii() && ND.is_match(c.encode_utf8(&mut [0; 4])).unwrap_or(false))
}

/// The value of a decimal digit of any script (Unicode `Nd`), as Python's
/// `int()` reads it. Decimal digits come in runs of 0 to 9.
pub fn digit_value(c: char) -> Option<u32> {
    if c.is_ascii_digit() {
        return Some(c as u32 - '0' as u32);
    }
    if !is_nd(c) {
        return None;
    }
    let mut back = 0u32;
    let mut u = c as u32;
    while u > 0 {
        match char::from_u32(u - 1) {
            Some(prev) if is_nd(prev) => {
                back += 1;
                u -= 1;
            }
            _ => break,
        }
    }
    Some(back % 10)
}

/// `int(text)` for a run of decimal digits; values past the range saturate.
pub fn digits_value(text: &str) -> Option<i128> {
    let mut total: i128 = 0;
    let mut any = false;
    for c in text.chars() {
        let d = digit_value(c)?;
        total = total.saturating_mul(10).saturating_add(i128::from(d));
        any = true;
    }
    any.then_some(total)
}

/// Python's `int(value)` for a JSON value: integers as they are, floats
/// truncated, `True`/`False` as 1/0, strings as Python reads an integer
/// literal (spaces around, a sign, digits of any script, single `_` between
/// digits). `None` when Python raises `TypeError` or `ValueError`.
pub fn py_int(v: &Value) -> Option<i128> {
    match v {
        Value::Bool(b) => Some(i128::from(*b)),
        Value::Number(n) => {
            if let Some(i) = n.as_i64() {
                Some(i128::from(i))
            } else if let Some(u) = n.as_u64() {
                Some(i128::from(u))
            } else {
                let f = n.as_f64()?;
                f.is_finite().then(|| f.trunc() as i128)
            }
        }
        Value::String(s) => {
            let t = py_strip(s);
            let (negative, body) = match t.chars().next() {
                Some('-') => (true, &t[1..]),
                Some('+') => (false, &t[1..]),
                _ => (false, t),
            };
            if body.is_empty() || body.starts_with('_') || body.ends_with('_') || body.contains("__") {
                return None;
            }
            let value = digits_value(&body.replace('_', ""))?;
            Some(if negative { -value } else { value })
        }
        _ => None,
    }
}

fn write_json_str(out: &mut String, s: &str) {
    out.push('"');
    for c in s.chars() {
        match c {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            '\u{8}' => out.push_str("\\b"),
            '\u{c}' => out.push_str("\\f"),
            c if (c as u32) < 0x20 => out.push_str(&format!("\\u{:04x}", c as u32)),
            c => out.push(c),
        }
    }
    out.push('"');
}

fn write_json_pretty(out: &mut String, v: &Value, level: usize) {
    const INDENT: &str = "  ";
    match v {
        Value::Null => out.push_str("null"),
        Value::Bool(b) => out.push_str(if *b { "true" } else { "false" }),
        Value::Number(n) => out.push_str(&number_str(n)),
        Value::String(s) => write_json_str(out, s),
        Value::Array(items) if items.is_empty() => out.push_str("[]"),
        Value::Object(map) if map.is_empty() => out.push_str("{}"),
        Value::Array(items) => {
            out.push('[');
            for (i, item) in items.iter().enumerate() {
                out.push_str(if i == 0 { "\n" } else { ",\n" });
                out.push_str(&INDENT.repeat(level + 1));
                write_json_pretty(out, item, level + 1);
            }
            out.push('\n');
            out.push_str(&INDENT.repeat(level));
            out.push(']');
        }
        Value::Object(map) => {
            out.push('{');
            for (i, (k, item)) in map.iter().enumerate() {
                out.push_str(if i == 0 { "\n" } else { ",\n" });
                out.push_str(&INDENT.repeat(level + 1));
                write_json_str(out, k);
                out.push_str(": ");
                write_json_pretty(out, item, level + 1);
            }
            out.push('\n');
            out.push_str(&INDENT.repeat(level));
            out.push('}');
        }
    }
}

/// `json.dumps(value, ensure_ascii=False, indent=2)`.
pub fn dumps_indent2(v: &Value) -> String {
    let mut out = String::new();
    write_json_pretty(&mut out, v, 0);
    out
}

fn write_json_compact(out: &mut String, v: &Value) {
    match v {
        Value::Array(items) => {
            out.push('[');
            for (i, item) in items.iter().enumerate() {
                if i > 0 {
                    out.push_str(", ");
                }
                write_json_compact(out, item);
            }
            out.push(']');
        }
        Value::Object(map) => {
            out.push('{');
            for (i, (k, item)) in map.iter().enumerate() {
                if i > 0 {
                    out.push_str(", ");
                }
                write_json_str(out, k);
                out.push_str(": ");
                write_json_compact(out, item);
            }
            out.push('}');
        }
        other => write_json_pretty(out, other, 0),
    }
}

/// `json.dumps(value, ensure_ascii=False)`: ", " and ": " between items, and
/// floats as `repr` writes them.
pub fn dumps(v: &Value) -> String {
    let mut out = String::new();
    write_json_compact(&mut out, v);
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn floats_are_written_as_python_repr_writes_them() {
        assert_eq!(float_repr(1e16), "1e+16");
        assert_eq!(float_repr(1e-5), "1e-05");
        assert_eq!(float_repr(123.0), "123.0");
        assert_eq!(float_repr(0.0001), "0.0001");
        assert_eq!(float_repr(1.5e300), "1.5e+300");
        assert_eq!(float_repr(-0.0), "-0.0");
        assert_eq!(float_repr(0.1), "0.1");
        assert_eq!(float_repr(123456.789), "123456.789");
    }

    #[test]
    fn repr_picks_quotes_and_escapes_as_python() {
        assert_eq!(str_repr("a'b"), "\"a'b\"");
        assert_eq!(str_repr("a\"b"), "'a\"b'");
        assert_eq!(str_repr("a'\"b"), "'a\\'\"b'");
        assert_eq!(
            str_repr("\u{a0}\u{200b}\u{7f}\u{85}é\u{1F600}\\\u{2028}\u{ad}\u{e000}"),
            "'\\xa0\\u200b\\x7f\\x85é\u{1F600}\\\\\\u2028\\xad\\ue000'"
        );
        assert_eq!(py_repr(&json!([1, "a", null, true, {"k": 1.5}])), "[1, 'a', None, True, {'k': 1.5}]");
    }

    #[test]
    fn int_reads_what_python_int_reads() {
        assert_eq!(py_int(&json!(" +1_000 ")), Some(1000));
        assert_eq!(py_int(&json!("\u{663}")), Some(3));
        assert_eq!(py_int(&json!("1__0")), None);
        assert_eq!(py_int(&json!("5.0")), None);
        assert_eq!(py_int(&json!(-3.7)), Some(-3));
        assert_eq!(py_int(&json!(true)), Some(1));
        assert_eq!(py_int(&json!(null)), None);
        assert_eq!(digit_value('\u{1D7D9}'), Some(1));
    }

    #[test]
    fn equal_numbers_are_one_key_and_mixed_sorting_fails() {
        let set = PySet::from_values([json!(1), json!(true), json!(1.0), json!("1")]).unwrap();
        assert_eq!(set.keys().count(), 2);
        assert!(PySet::from_values([json!([1])]).is_err());
        assert!(py_sorted(vec![json!("a"), json!(1)]).is_err());
        assert!(py_sorted(vec![json!(null)]).is_ok());
        assert_eq!(py_sorted(vec![json!(2), json!(1.5), json!(true)]).unwrap(), vec![json!(true), json!(1.5), json!(2)]);
    }

    #[test]
    fn compact_json_matches_python_dumps() {
        let v = json!({"a": [], "b": {"c": [1, 1e16, "é\n"]}, "d": null});
        assert_eq!(dumps(&v), "{\"a\": [], \"b\": {\"c\": [1, 1e+16, \"é\\n\"]}, \"d\": null}");
    }

    #[test]
    fn rounding_to_four_digits_decides_on_the_binary_value() {
        assert_eq!(round_to(0.33333, 4), 0.3333);
        assert_eq!(round_to(0.00005, 4), 0.0001);
        assert_eq!(round_to(2.0 / 3.0, 4), 0.6667);
    }

    #[test]
    fn pretty_json_matches_python_indent_two() {
        let v = json!({"a": [], "b": {}, "c": [1, {"d": "é\u{1}"}], "e": 1e16});
        assert_eq!(
            dumps_indent2(&v),
            "{\n  \"a\": [],\n  \"b\": {},\n  \"c\": [\n    1,\n    {\n      \"d\": \"é\\u0001\"\n    }\n  ],\n  \"e\": 1e+16\n}"
        );
    }
}
