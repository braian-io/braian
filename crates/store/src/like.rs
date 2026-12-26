/// Case-insensitive substring pattern for `ILIKE ... ESCAPE '\'`.
///
/// `%`, `_` and `\` in the query are escaped so a typed wildcard is literal.
pub(crate) fn like_contains(query: Option<&str>) -> Option<String> {
    let query = query.map(str::trim).filter(|item| !item.is_empty())?;
    let mut pattern = String::with_capacity(query.len() + 2);
    pattern.push('%');
    for ch in query.chars() {
        if matches!(ch, '%' | '_' | '\\') {
            pattern.push('\\');
        }
        pattern.push(ch);
    }
    pattern.push('%');
    Some(pattern)
}

#[cfg(test)]
mod tests {
    use super::like_contains;

    #[test]
    fn wraps_and_escapes_wildcards() {
        assert_eq!(like_contains(None), None);
        assert_eq!(like_contains(Some("  ")), None);
        assert_eq!(like_contains(Some("Chair")), Some("%Chair%".into()));
        assert_eq!(like_contains(Some("100%")), Some("%100\\%%".into()));
        assert_eq!(like_contains(Some("a_b")), Some("%a\\_b%".into()));
    }
}
