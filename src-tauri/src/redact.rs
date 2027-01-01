//! Smart redact (PRD ED-17): finds sensitive text in recognised lines (emails, phone and card
//! numbers, IP addresses, API keys and tokens) so the editor can offer to blur it. Matching is
//! plain pattern work on the text; `ocr::find_sensitive` turns the matches into image boxes.

use std::ops::Range;
use std::sync::LazyLock;

use regex::Regex;
use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    Key,
    Card,
    Email,
    Ip,
    Phone,
}

/// A match in one line of text: its kind and byte range.
#[derive(Clone, Debug, PartialEq)]
pub struct Hit {
    pub kind: Kind,
    pub range: Range<usize>,
}

static KEY: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(concat!(
        r"\b(?:",
        r"(?:sk|pk|rk)[-_](?:live|test|proj|ant|api\d*)?[-_]?[A-Za-z0-9_\-]{16,}", // Stripe, OpenAI, Anthropic …
        r"|gh[oprsu]_[A-Za-z0-9]{30,}",                                          // GitHub
        r"|github_pat_[A-Za-z0-9_]{30,}",
        r"|xox[abposr]-[A-Za-z0-9\-]{10,}",                                     // Slack
        r"|AKIA[0-9A-Z]{16}",                                                    // AWS access key
        r"|AIza[0-9A-Za-z_\-]{35}",                                              // Google API key
        r"|eyJ[A-Za-z0-9_\-]{10,}\.[A-Za-z0-9_\-]{10,}\.[A-Za-z0-9_\-]{10,}",    // JWT
        r")"
    ))
    .unwrap()
});
/// Long random-looking strings: 32+ letters/digits mixing both. Catches tokens without a
/// known prefix (and, rarely, a long hash, which is usually fine to blur too).
static TOKEN: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"\b[A-Za-z0-9_\-]{32,}\b").unwrap());
static CARD: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"\b\d(?:[ \-]?\d){12,18}\b").unwrap());
/// Letters with accents too, and Greek and Cyrillic ones. Not Chinese or Japanese: they're written
/// without spaces, so the words around an address would count as part of it.
///
/// Reading a picture can put a space beside the @ or a dot that isn't there. Hiding a word too many
/// is better than missing an address, so those count. After a dot it's usually the next sentence, so
/// there only a well-known ending does.
static EMAIL: LazyLock<Regex> = LazyLock::new(|| {
    const LETTER: &str = r"A-Za-z\u{C0}-\u{24F}\u{300}-\u{36F}\u{370}-\u{52F}\u{1E00}-\u{1EFF}";
    let name = format!(r"[{LETTER}0-9._%+\-]+(?:['’][{LETTER}0-9._%+\-]+)*");
    let part = format!(r"[{LETTER}0-9\-]+");
    let end = format!(r"(?:(?:\s?\.{part})*\s?\.[{LETTER}]{{2,}}|(?:\.{part})*\.\s(?:com|org|net|edu|gov|io)\b)");
    Regex::new(&format!(r"{name}\s?@\s?{part}{end}")).unwrap()
});
static IP: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"\b(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\b").unwrap()
});
static PHONE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?:\+\d{1,3}[\s.\-]?)?(?:\(\d{1,4}\)[\s.\-]?)?\d{2,4}(?:[\s.\-]?\d{2,4}){1,4}").unwrap());

fn digits(s: &str) -> Vec<u32> {
    s.chars().filter_map(|c| c.to_digit(10)).collect()
}

/// The Luhn checksum every payment card number passes.
fn luhn(d: &[u32]) -> bool {
    let sum: u32 = d
        .iter()
        .rev()
        .enumerate()
        .map(|(i, &x)| if i % 2 == 1 { if x * 2 > 9 { x * 2 - 9 } else { x * 2 } } else { x })
        .sum();
    sum.is_multiple_of(10)
}

/// Finds sensitive text in one line. Matches never overlap: earlier kinds win (a card number
/// is not also reported as a phone number).
pub fn find(text: &str) -> Vec<Hit> {
    let mut hits: Vec<Hit> = Vec::new();
    let mut add = |kind: Kind, range: Range<usize>| {
        if !hits.iter().any(|h| h.range.start < range.end && range.start < h.range.end) {
            hits.push(Hit { kind, range });
        }
    };
    for m in KEY.find_iter(text) {
        add(Kind::Key, m.range());
    }
    for m in TOKEN.find_iter(text) {
        let s = m.as_str();
        let letters = s.chars().filter(|c| c.is_ascii_alphabetic()).count();
        let nums = s.chars().filter(|c| c.is_ascii_digit()).count();
        if letters >= 6 && nums >= 4 {
            add(Kind::Key, m.range());
        }
    }
    for m in CARD.find_iter(text) {
        let d = digits(m.as_str());
        if (13..=19).contains(&d.len()) && luhn(&d) {
            add(Kind::Card, m.range());
        }
    }
    for m in EMAIL.find_iter(text) {
        add(Kind::Email, m.range());
    }
    for m in IP.find_iter(text) {
        add(Kind::Ip, m.range());
    }
    for m in PHONE.find_iter(text) {
        let s = m.as_str();
        let n = digits(s).len();
        // Phone-shaped: 9–15 digits, and not a bare run of digits (order numbers, ids) unless
        // it starts with + (an international number).
        let separated = s.chars().any(|c| !c.is_ascii_digit());
        // Dates like 2026-12-21 have only 8 digits; times and versions are shorter still.
        if (9..=15).contains(&n) && (separated || s.starts_with('+')) {
            add(Kind::Phone, m.range());
        }
    }
    hits.sort_by_key(|h| h.range.start);
    hits
}

static WEB: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(concat!(
        r"(?i)\b(?:https?://|www\.)[^\s<>]+",
        r"|\b(?:\w[\w\-]*\.)+(?:com|org|net|io|dev|co|gov|edu|uk|de|fr|es|it|eu|ca|au|nl|ch|se|us|jp|in|br|app|ai|me|info|shop|store)\b(?:/[^\s<>]*)?",
    ))
    .unwrap()
});
static DATE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^\d{4}[\-./]\d\d?[\-./]\d\d?\b").unwrap());
/// Ends that are as likely to be a file or a word when there's nothing after them.
const UNSURE: [&str; 6] = [".app", ".ai", ".me", ".in", ".it", ".us"];

/// Web addresses, emails and phone numbers in one line, each with the link it makes.
pub fn links(text: &str) -> Vec<(Range<usize>, String)> {
    let mut out: Vec<(Range<usize>, String)> = Vec::new();
    for hit in find(text) {
        let s = &text[hit.range.clone()];
        match hit.kind {
            // With a space in it, it may not be one: "find us @harborcafe.com".
            Kind::Email if !s.contains(char::is_whitespace) => out.push((hit.range, format!("mailto:{s}"))),
            // A date and the hour after it have as many digits as a phone number.
            Kind::Phone if !DATE.is_match(s) => {
                let number: String = s.chars().filter(|c| c.is_ascii_digit() || *c == '+').collect();
                out.push((hit.range, format!("tel:{number}")));
            }
            _ => {}
        }
    }
    for m in WEB.find_iter(text) {
        // What ends the sentence isn't part of it, nor is a bracket it stands in.
        let mut s = m.as_str().trim_end_matches(['.', ',', ';', ':', '!', '?', '\'', '"', '”', '’', '…']);
        while s.ends_with([')', ']']) && s.matches(['(', '[']).count() < s.matches([')', ']']).count() {
            s = &s[..s.len() - 1];
        }
        let lower = s.to_lowercase();
        let whole = lower.starts_with("http://") || lower.starts_with("https://");
        if !whole && !lower.starts_with("www.") && UNSURE.iter().any(|e| lower.ends_with(e)) {
            continue;
        }
        let range = m.start()..m.start() + s.len();
        if out.iter().any(|(r, _)| r.start < range.end && range.start < r.end) {
            continue;
        }
        out.push((range, if whole { s.to_string() } else { format!("https://{s}") }));
    }
    out.sort_by_key(|(r, _)| r.start);
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_what_can_be_clicked() {
        let urls = |s: &str| links(s).into_iter().map(|(_, u)| u).collect::<Vec<_>>();
        assert_eq!(urls("Email hello@harborcafe.com or call (555) 010-0142."), ["mailto:hello@harborcafe.com", "tel:5550100142"]);
        assert_eq!(urls("The menu (harborcafe.com/menu) is on www.example.org."), ["https://harborcafe.com/menu", "https://www.example.org"]);
        assert_eq!(urls("See https://example.com/a_(b)?c=d, please"), ["https://example.com/a_(b)?c=d"]);
        assert_eq!(urls("café.example.com/menu"), ["https://café.example.com/menu"]);
        assert!(urls("Open GrabThat.app, main.rs and notes.txt at 10.30").is_empty());
        assert!(urls("2026-12-27 09:41, 4242 4242 4242 4242, 192.168.100.200").is_empty());
    }

    fn kinds(text: &str) -> Vec<(Kind, &str)> {
        find(text).into_iter().map(|h| (h.kind, &text[h.range])).collect()
    }

    #[test]
    fn finds_each_kind() {
        assert_eq!(kinds("Contact jane.doe@example.co.uk today"), vec![(Kind::Email, "jane.doe@example.co.uk")]);
        assert_eq!(kinds("Call +1 (415) 555-0132 now"), vec![(Kind::Phone, "+1 (415) 555-0132")]);
        assert_eq!(kinds("Tel: 020 7946 0958"), vec![(Kind::Phone, "020 7946 0958")]);
        assert_eq!(kinds("Card 4242 4242 4242 4242 exp 12/28"), vec![(Kind::Card, "4242 4242 4242 4242")]);
        assert_eq!(kinds("host 192.168.1.20 port 22"), vec![(Kind::Ip, "192.168.1.20")]);
        assert_eq!(kinds("key AKIAIOSFODNN7EXAMPLE ok"), vec![(Kind::Key, "AKIAIOSFODNN7EXAMPLE")]);
        assert_eq!(
            kinds("token ghp_aBcDeFgHiJkLmNoPqRsTuVwXyZ0123456789"),
            vec![(Kind::Key, "ghp_aBcDeFgHiJkLmNoPqRsTuVwXyZ0123456789")]
        );
        assert_eq!(
            kinds("export API=sk-ant-api03-Ab12Cd34Ef56Gh78Ij90"),
            vec![(Kind::Key, "sk-ant-api03-Ab12Cd34Ef56Gh78Ij90")]
        );
    }

    #[test]
    fn finds_every_way_an_email_is_written_or_misread() {
        for (line, email) in [
            ("write to zoé@example.org", "zoé@example.org"),
            ("write to zoe\u{301}@example.org", "zoe\u{301}@example.org"), // the accent on its own
            ("Jürgen: jürgen.groß@müller.de, or call", "jürgen.groß@müller.de"),
            ("пишите на иван@пример.рф сегодня", "иван@пример.рф"),
            ("o'brien@example.com", "o'brien@example.com"),
            ("'jane@example.com'", "jane@example.com"),
            ("sent to person4 @example.com", "person4 @example.com"),
            ("sent to person4@ example.com", "person4@ example.com"),
            ("sent to person4 @ example.com", "person4 @ example.com"),
            ("jane@example .com", "jane@example .com"),
            ("jane@example. com", "jane@example. com"),
            ("jane@mail.example .co.uk now", "jane@mail.example .co.uk"),
            ("Ask jane@example.com. Then wait", "jane@example.com"),
            ("Ask jane@example.com. Come early", "jane@example.com"),
            ("联系jane@example.com谢谢", "jane@example.com"),
        ] {
            assert_eq!(kinds(line), [(Kind::Email, email)], "{line}");
        }
        // One that may only look like an address isn't a link to write to.
        let urls: Vec<String> = links("Find us @harborcafe.com or zoé@example.org").into_iter().map(|(_, u)| u).collect();
        assert_eq!(urls, ["https://harborcafe.com", "mailto:zoé@example.org"]);
    }

    #[test]
    fn leaves_ordinary_text_alone() {
        for s in [
            "Released 2026-12-21 at 09:41",
            "Version 1.24.3 build 5678",
            "Order 12345678 shipped",
            "Total $1,234.56 for 3 items",
            "4242 4242 4242 4241", // fails Luhn
            "see section 3.2.1",
            "The quick brown fox jumps over the lazy dog",
            "Lunch @ noon. Bring a coat",
            "Thanks @jane, see you at 5",
            "3 apples @ $1.20 each",
            "3 apples @ 1.20 each",
        ] {
            assert!(find(s).is_empty(), "false hit in {s:?}: {:?}", kinds(s));
        }
    }

    #[test]
    fn one_kind_per_span() {
        // A card number must not also come back as a phone number.
        let k = kinds("5555-5555-5555-4444");
        assert_eq!(k, vec![(Kind::Card, "5555-5555-5555-4444")]);
        let both = kinds("mail a@b.io or call 415-555-0132");
        assert_eq!(both, vec![(Kind::Email, "a@b.io"), (Kind::Phone, "415-555-0132")]);
    }
}
