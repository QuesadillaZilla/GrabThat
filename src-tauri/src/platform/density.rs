//! How many pixels a picture file says it has to an inch, which a Mac reads by itself. It's for
//! printing one as big as it was on screen.

/// Across and down, or none if the file doesn't say. PNG and JPEG, the kinds `settings` notes it in.
pub fn of(file: &[u8]) -> Option<(f64, f64)> {
    let pair = |(x, y): (f64, f64)| (x > 0.0 && y > 0.0).then_some((x, y));
    pair(if file.starts_with(b"\x89PNG\r\n\x1a\n") { png(file)? } else { jpeg(file)? })
}

fn png(file: &[u8]) -> Option<(f64, f64)> {
    let number = |b: &[u8]| Some(u32::from_be_bytes(b.try_into().ok()?));
    let mut at = 8;
    loop {
        let long = number(file.get(at..at + 4)?)? as usize;
        match file.get(at + 4..at + 8)? {
            b"pHYs" => {
                let b = file.get(at + 8..at + 17)?;
                let inch = |n: u32| n as f64 * 0.0254;
                return (b[8] == 1).then_some((inch(number(&b[..4])?), inch(number(&b[4..8])?)));
            }
            b"IDAT" => return None, // it can only come before
            _ => at = at.checked_add(long)?.checked_add(12)?,
        }
    }
}

fn jpeg(file: &[u8]) -> Option<(f64, f64)> {
    let head = file.get(..18)?;
    if !head.starts_with(&[0xff, 0xd8, 0xff, 0xe0]) || &head[6..11] != b"JFIF\0" {
        return None;
    }
    let two = |at: usize| u16::from_be_bytes([head[at], head[at + 1]]) as f64;
    match head[13] {
        1 => Some((two(14), two(16))),
        2 => Some((two(14) * 2.54, two(16) * 2.54)),
        _ => None, // only its shape
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn chunk(name: &[u8], data: &[u8]) -> Vec<u8> {
        [&(data.len() as u32).to_be_bytes(), name, data, &[0; 4]].concat()
    }

    #[test]
    fn a_png_says_it_before_its_pixels() {
        let start = [b"\x89PNG\r\n\x1a\n".to_vec(), chunk(b"IHDR", &[0; 13])].concat();
        let dense = chunk(b"pHYs", b"\0\0\x16\x25\0\0\x16\x25\x01"); // 5669 per metre
        let (x, y) = of(&[start.clone(), dense.clone(), chunk(b"IDAT", &[])].concat()).unwrap();
        assert!((x - 144.0).abs() < 0.01 && x == y, "{x}");
        assert_eq!(of(&[start.clone(), chunk(b"IDAT", &[]), dense].concat()), None);
        assert_eq!(of(&start), None, "cut short");
        assert_eq!(of(&[start, chunk(b"pHYs", &[0; 9])].concat()), None, "no unit");
    }

    #[test]
    fn a_jpeg_says_it_at_the_start() {
        let mut j = b"\xff\xd8\xff\xe0\0\x10JFIF\0\x01\x02\x01\0\x6c\0\x6c\0\0".to_vec();
        assert_eq!(of(&j), Some((108.0, 108.0)));
        j[13] = 0;
        assert_eq!(of(&j), None);
        assert_eq!(of(b"RIFF"), None);
    }
}
