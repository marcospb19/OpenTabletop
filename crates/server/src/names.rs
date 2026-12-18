use opentabletop_protocol::Token;

/// Random bytes from the OS. Panics if it has none, since nothing here would be safe then. Only the
/// request or room that asked for them fails
fn random<const N: usize>() -> [u8; N] {
    let mut bytes = [0; N];
    getrandom::fill(&mut bytes).expect("the operating system provides random bytes");
    bytes
}

pub(crate) fn random_seed() -> u64 {
    u64::from_le_bytes(random())
}

pub(crate) fn random_u32() -> u32 {
    u32::from_le_bytes(random())
}

/// 192 random bits, as text that fits in a URL
fn secret() -> String {
    use std::fmt::Write;
    let mut text = String::with_capacity(48);
    for byte in random::<24>() {
        let _ = write!(text, "{byte:02x}");
    }
    text
}

pub(crate) fn new_token() -> Token {
    Token(secret())
}

/// Letters that are hard to mishear. No C/K, M/N or P/B pairs, and no E, which
/// sounds like an I in English
const CONSONANTS: &[u8; 12] = b"BDFGKLMRSTVZ";
const VOWELS: &[u8; 4] = b"AIOU";

/// Four syllables, e.g. `MIRU-KAFO`: 5.3 million codes
pub(crate) fn new_code() -> String {
    let mut code = String::with_capacity(9);
    for (i, byte) in random::<4>().into_iter().enumerate() {
        if i == 2 {
            code.push('-');
        }
        // 256 isn't a multiple of 48, so a few syllables are slightly more common. Codes are for
        // finding a room, not for keeping it secret
        let syllable = usize::from(byte) % (CONSONANTS.len() * VOWELS.len());
        code.push(CONSONANTS[syllable / VOWELS.len()].into());
        code.push(VOWELS[syllable % VOWELS.len()].into());
    }
    code
}

/// A code as a person typed it, in the form the server uses
pub(crate) fn tidy_code(typed: &str) -> Option<String> {
    if typed.len() > 32 {
        return None;
    }
    let letters = typed.chars().filter(|c| !c.is_whitespace() && *c != '-');
    let letters: String = letters.map(|c| c.to_ascii_uppercase()).collect();
    if letters.len() != 8 || !letters.bytes().all(|b| b.is_ascii_uppercase()) {
        return None;
    }
    let (first, second) = letters.split_at(4);
    Some(format!("{first}-{second}"))
}

/// A nickname without extra spaces, if it's acceptable. Letters of any script are fine. Invisible
/// and direction-changing characters aren't, because they let one player pass for another
pub(crate) fn tidy_nickname(typed: &str, max_length: usize) -> Option<String> {
    if typed.len() > max_length.saturating_mul(8) {
        return None;
    }
    let name = typed.split_whitespace().collect::<Vec<_>>().join(" ");
    let allowed = |c: char| c.is_alphanumeric() || " -_.'".contains(c);
    let length = name.chars().count();
    let fine = (1..=max_length).contains(&length)
        && name.chars().all(allowed)
        && name.chars().any(char::is_alphanumeric);
    fine.then_some(name)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashSet;

    #[test]
    fn codes_can_be_typed_any_way() {
        for _ in 0..100 {
            let code = new_code();
            assert_eq!(code.len(), 9);
            assert_eq!(tidy_code(&code).as_ref(), Some(&code));
            let typed = format!(" {} ", code.to_lowercase().replace('-', " "));
            assert_eq!(tidy_code(&typed), Some(code));
        }
        for bad in ["", "MIRU", "MIRU-KAF0", "MIRU-KAFO-X", "../../etc"] {
            assert_eq!(tidy_code(bad), None, "{bad}");
        }
    }

    #[test]
    fn secrets_are_long_and_never_repeat() {
        let secrets: HashSet<_> = (0..1000).map(|_| secret()).collect();
        assert_eq!(secrets.len(), 1000);
        assert!(secrets.iter().all(|s| s.len() == 48));
    }

    #[test]
    fn nicknames_are_tidied_or_refused() {
        let tidy = |name| tidy_nickname(name, 20);
        assert_eq!(tidy("  Ana   Maria "), Some("Ana Maria".into()));
        for good in ["Zoë", "Łukasz", "さくら", "J.R.", "o'Neill", "x_1"] {
            assert_eq!(tidy(good), Some(good.into()));
        }
        let long = "a".repeat(21);
        let bad = [
            "",
            "  ",
            "...",
            "<b>hi</b>",
            "a\u{202e}b",
            "a\u{200b}b",
            "a\0b",
            &long,
        ];
        for bad in bad {
            assert_eq!(tidy(bad), None, "{bad:?}");
        }
    }
}
