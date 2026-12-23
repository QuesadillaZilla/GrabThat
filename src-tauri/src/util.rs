//! Small helpers shared across modules.

/// Turns any error into the plain message commands hand back to the frontend.
pub fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}

/// The size of a `w`×`h` image scaled down to fit inside `max_w`×`max_h`, keeping its aspect
/// ratio. Never scales up, and never returns a zero side, so it's always a valid thumbnail.
pub fn fit(w: u32, h: u32, max_w: u32, max_h: u32) -> (u32, u32) {
    let s = (max_w as f64 / w as f64).min(max_h as f64 / h as f64).min(1.0);
    (((w as f64 * s).round() as u32).max(1), ((h as f64 * s).round() as u32).max(1))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn fit_keeps_aspect_and_never_grows() {
        // Wide: the width decides.
        assert_eq!(fit(2000, 1000, 240, 150), (240, 120));
        // Tall: the height decides.
        assert_eq!(fit(1000, 2000, 240, 150), (75, 150));
        // Already small enough: unchanged.
        assert_eq!(fit(100, 50, 240, 150), (100, 50));
        // A sliver still gets a pixel.
        assert_eq!(fit(10000, 1, 180, 180), (180, 1));
    }
}
