//! Numbers typed with a decimal comma, for the values other programs read.
//!
//! "3,14" is 3.14, not 314: removing every comma, as if commas only grouped
//! thousands, changes what the person wrote. A value that can be read one way
//! only is read that way ("3,14", "1.234,5", "1,234.5"). "1,234" and "1.234"
//! can be read two ways: the rest of the column decides, and when nothing in
//! the column says which mark is the decimal one, commas are taken to group
//! thousands. What the person typed is kept as it is in the program's own
//! files; only the typed values written for other programs are read here.

#[derive(Clone, Copy, PartialEq, Debug)]
enum Mark {
    Comma,
    Point,
}

/// Whether `v` is written as a number whose decimal mark is `decimal`, with
/// or without the other mark grouping thousands.
fn written_with(v: &str, decimal: Mark) -> bool {
    let (mark, group) = match decimal {
        Mark::Comma => (',', '.'),
        Mark::Point => ('.', ','),
    };
    let v = v.strip_prefix(['+', '-']).unwrap_or(v);
    let (whole, fraction) = match v.split_once(mark) {
        Some((w, f)) => (w, Some(f)),
        None => (v, None),
    };
    let digits = |s: &str| s.bytes().all(|b| b.is_ascii_digit());
    if fraction.is_some_and(|f| f.is_empty() || !digits(f)) {
        return false;
    }
    if !whole.contains(group) {
        // ",5" has no whole part; "" on its own is no number.
        return digits(whole) && (!whole.is_empty() || fraction.is_some());
    }
    // Groups of three, after a first one that doesn't start with zero
    // ("0,500" is a half, not five hundred).
    let mut groups = whole.split(group);
    let first = groups.next().unwrap_or("");
    !first.is_empty() && first.len() <= 3 && !first.starts_with('0') && digits(first) && groups.all(|g| g.len() == 3 && digits(g))
}

/// The one way `v` can be read, when there is only one.
fn only_mark(v: &str) -> Option<Mark> {
    if !v.contains([',', '.']) {
        return None;
    }
    match (written_with(v, Mark::Comma), written_with(v, Mark::Point)) {
        (true, false) => Some(Mark::Comma),
        (false, true) => Some(Mark::Point),
        _ => None,
    }
}

/// How the numbers of one column (or one numeric characteristic) are written.
#[derive(Clone, Copy, Default)]
pub(crate) struct Column(Option<Mark>);

impl Column {
    /// The mark most of the values that can be read one way use.
    pub(crate) fn of<S: AsRef<str>>(values: impl IntoIterator<Item = S>) -> Self {
        let (mut comma, mut point) = (0usize, 0usize);
        for v in values {
            match only_mark(v.as_ref().trim()) {
                Some(Mark::Comma) => comma += 1,
                Some(Mark::Point) => point += 1,
                None => {}
            }
        }
        Column(match comma.cmp(&point) {
            std::cmp::Ordering::Greater => Some(Mark::Comma),
            std::cmp::Ordering::Less => Some(Mark::Point),
            std::cmp::Ordering::Equal => None,
        })
    }

    /// The number a value of this column stands for, if it is one.
    pub(crate) fn parse(&self, raw: &str) -> Option<f64> {
        let v = raw.trim();
        let mark = only_mark(v).or_else(|| self.0.filter(|&m| written_with(v, m)));
        let plain = match mark {
            Some(Mark::Comma) => v.replace('.', "").replace(',', "."),
            _ => v.replace(',', ""),
        };
        plain.trim().parse::<f64>().ok().filter(|n| n.is_finite())
    }
}

#[cfg(test)]
mod tests {
    use super::Column;

    fn read(column: &[&str], v: &str) -> Option<f64> {
        Column::of(column).parse(v)
    }

    #[test]
    fn a_value_that_can_be_read_one_way_is_read_that_way() {
        for (raw, n) in [("3,14", 3.14), ("-0,5", -0.5), (",5", 0.5), ("0,500", 0.5), ("1.234,5", 1234.5), ("1,234.5", 1234.5), ("3.14", 3.14), ("1.234.567", 1234567.0), ("1,234,567", 1234567.0), (" 7,0 ", 7.0), ("42", 42.0), ("-3", -3.0), ("1e3", 1000.0)] {
            assert_eq!(read(&[], raw), Some(n), "{raw}");
        }
        // Even against what the rest of the column does.
        assert_eq!(read(&["1.5", "2.5"], "3,14"), Some(3.14));
        assert_eq!(read(&["1,5", "2,5"], "3.14"), Some(3.14));
    }

    #[test]
    fn the_column_decides_a_value_that_can_be_read_two_ways() {
        assert_eq!(read(&["1,5", "1,234"], "1,234"), Some(1.234));
        assert_eq!(read(&["1,5", "1.234"], "1.234"), Some(1234.0));
        assert_eq!(read(&["1.5", "1.234"], "1.234"), Some(1.234));
        assert_eq!(read(&["1.5", "1,234"], "1,234"), Some(1234.0));
    }

    #[test]
    fn with_nothing_to_go_by_commas_group_thousands() {
        assert_eq!(read(&["1,234", "2,000"], "1,234"), Some(1234.0));
        assert_eq!(read(&["1.234"], "1.234"), Some(1.234));
        assert_eq!(read(&["1,5", "1.5"], "1,234"), Some(1234.0));
    }

    #[test]
    fn what_is_not_a_number_is_not_one() {
        for raw in ["", "  ", "abc", "3,5%", "R$ 3,14", "1,2,3x", "inf", "NaN"] {
            assert_eq!(read(&[], raw), None, "{raw}");
        }
    }
}
