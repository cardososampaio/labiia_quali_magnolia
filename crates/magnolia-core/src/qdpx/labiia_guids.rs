//! Upper-casing the GUIDs in a project's XML, for large projects.
//!
//! The same replacement as matching `\b(names)="([^"]+)"` over the whole
//! document and upper-casing the GUIDs in each value, found by scanning for
//! `="` instead: with accented text a word boundary makes a regular
//! expression read a large file many times more slowly.

use regex::Regex;

pub(crate) fn uppercase(xml: &str, attr_names: &str) -> String {
    let name_re = Regex::new(&format!(r"^(?:{attr_names})$")).unwrap();
    let guid_re = Regex::new(
        r"\b([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})\b",
    )
    .unwrap();
    let word = Regex::new(r"^\w$").unwrap();
    let bytes = xml.as_bytes();
    let is_word = |c: char| {
        if c.is_ascii() {
            c.is_ascii_alphanumeric() || c == '_'
        } else {
            word.is_match(c.encode_utf8(&mut [0; 4]))
        }
    };
    let mut out = String::with_capacity(xml.len());
    // What's been copied to `out`, and where to look next.
    let (mut copied, mut at) = (0, 0);
    while let Some(found) = xml[at..].find("=\"") {
        let equals = at + found;
        let value = equals + 2;
        at = value;
        // The word right before `="`.
        let name = xml[..equals]
            .char_indices()
            .rev()
            .take_while(|&(_, c)| is_word(c))
            .last()
            .map_or(equals, |(i, _)| i);
        if name == equals || !name_re.is_match(&xml[name..equals]) {
            continue;
        }
        let Some(length) = bytes[value..].iter().position(|&b| b == b'"') else {
            continue;
        };
        if length == 0 {
            continue;
        }
        let end = value + length;
        at = end + 1;
        let v = &xml[value..end];
        if v.bytes().any(|b| matches!(b, b'a'..=b'f')) {
            out.push_str(&xml[copied..value]);
            out.push_str(&guid_re.replace_all(v, |g: &regex::Captures| g[1].to_uppercase()));
            copied = end;
        }
    }
    out.push_str(&xml[copied..]);
    out
}

#[cfg(test)]
mod tests {
    use regex::Regex;

    const NAMES: &str = "guid|targetGUID|creatingUser(?:GUID)?";

    /// The replacement as one expression says it.
    fn by_expression(xml: &str) -> String {
        let attr = Regex::new(&format!(r#"\b({NAMES})="([^"]+)""#)).unwrap();
        let guid = Regex::new(r"\b([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})\b").unwrap();
        attr.replace_all(xml, |c: &regex::Captures| format!("{}=\"{}\"", &c[1], guid.replace_all(&c[2], |g: &regex::Captures| g[1].to_uppercase()))).into_owned()
    }

    #[test]
    fn upper_cases_what_the_expression_does() {
        let g = "abcdef01-2345-6789-abcd-ef0123456789";
        let xml = [
            format!(r#"<A guid="{g}" targetGUID="{g} {g}" name="{g}"/>"#),
            format!(r#"<B creatingUser="{g}" creatingUserGUID="x{g}" myguid="{g}" x:guid="{g}"/>"#),
            format!(r#"<C guid="" name="ção guid="{g}" éguid="{g}" ção-guid="{g}"/>"#),
            format!(r#"<D>guid="{g}" and an open quote guid="{g}</D>"#),
            format!(r#"<E guid="{}" /> ="guid="{g}""#, g.to_uppercase()),
            r#"guid=""#.to_string(),
        ]
        .join("\n");
        for end in 0..=xml.len() {
            if xml.is_char_boundary(end) {
                assert_eq!(super::uppercase(&xml[..end], NAMES), by_expression(&xml[..end]), "{end}");
            }
        }
    }
}
