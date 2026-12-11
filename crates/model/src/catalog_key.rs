//! Catalog key format shared by API, model drafts and proposals.

/// Lowercase letters, digits, hyphens and underscores; must start with a letter or digit.
pub fn valid_catalog_key(key: &str) -> bool {
    !key.is_empty()
        && key.len() <= 64
        && key
            .chars()
            .next()
            .is_some_and(|ch| ch.is_ascii_lowercase() || ch.is_ascii_digit())
        && key
            .chars()
            .all(|ch| ch.is_ascii_lowercase() || ch.is_ascii_digit() || ch == '-' || ch == '_')
}

#[cfg(test)]
mod tests {
    use super::valid_catalog_key;

    #[test]
    fn accepts_hyphens_and_underscores() {
        assert!(valid_catalog_key("product"));
        assert!(valid_catalog_key("nordic-supplier"));
        assert!(valid_catalog_key("test_a"));
        assert!(valid_catalog_key("sap_2"));
    }

    #[test]
    fn rejects_invalid_keys() {
        assert!(!valid_catalog_key(""));
        assert!(!valid_catalog_key("_leading"));
        assert!(!valid_catalog_key("UPPER"));
        assert!(!valid_catalog_key("has space"));
        assert!(!valid_catalog_key("dot.key"));
    }
}
