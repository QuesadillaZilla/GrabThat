//! Where things on the Rust card are at any moment: CSS's easing curves, the pile's poses, going
//! through it, and how a capture fits on a picture. The same numbers as `pile.ts` and
//! `browse.svelte.ts`, with nothing drawn here, so it can be tested. Times are in seconds.

/// x, y, turn in degrees, scale, opacity.
pub type Pose = [f64; 5];

/// In order: scrolled past, front, the three behind it, hidden.
pub const POSES: [Pose; 6] = [
    [-20.0, 74.0, -22.0, 1.0, 0.0],
    [0.0, 0.0, -9.0, 1.0, 1.0],
    [6.0, -10.0, -4.0, 0.95, 1.0],
    [11.0, -19.0, 1.0, 0.9, 1.0],
    [14.0, -27.0, 5.0, 0.84, 1.0],
    [14.0, -27.0, 5.0, 0.7, 0.0],
];

pub fn mix(a: Pose, b: Pose, t: f64) -> Pose {
    std::array::from_fn(|k| a[k] + (b[k] - a[k]) * t)
}

/// A picture's place when it's `rel` behind the front one: 0 is the front, -1 has gone.
pub fn pose_at(rel: f64) -> Pose {
    let c = rel.clamp(-1.0, 4.0);
    let i = ((c + 1.0).floor() as usize).min(4);
    let mut p = mix(POSES[i], POSES[i + 1], c + 1.0 - i as f64);
    if rel < 0.0 {
        p[4] = ((1.0 + rel) * 1.7).clamp(0.0, 1.0);
    }
    p
}

/// Squared up after Copy all.
pub fn filed_at(i: usize) -> Pose {
    [3.0 * i as f64, -5.0 * i as f64, -3.0, 1.0, if i < 4 { 1.0 } else { 0.0 }]
}

/// CSS's cubic-bezier.
#[derive(Clone, Copy)]
pub struct Ease(pub f64, pub f64, pub f64, pub f64);

pub const EASE: Ease = Ease(0.25, 0.1, 0.25, 1.0);
pub const EASE_OUT: Ease = Ease(0.0, 0.0, 0.58, 1.0);

impl Ease {
    pub fn at(self, x: f64) -> f64 {
        if x <= 0.0 || x >= 1.0 {
            return x.clamp(0.0, 1.0);
        }
        let curve = |a: f64, b: f64, t: f64| ((1.0 - 3.0 * b + 3.0 * a) * t + (3.0 * b - 6.0 * a)) * t * t + 3.0 * a * t;
        let (mut lo, mut hi) = (0.0, 1.0);
        for _ in 0..30 {
            let mid = (lo + hi) / 2.0;
            if curve(self.0, self.2, mid) < x { lo = mid } else { hi = mid }
        }
        curve(self.1, self.3, (lo + hi) / 2.0)
    }

    /// How far along something is that runs from `a` to `b`.
    pub fn between(self, a: f64, b: f64, t: f64) -> f64 {
        self.at((t - a) / (b - a))
    }
}

/// Flat on the dashed spot, from the front of the pile.
const SPOT: (f64, f64) = (-22.0, 38.0);

/// How long a capture's landing runs, once it starts.
pub const LANDING: f64 = 0.95;
pub const DROP: f64 = 0.44;

/// A new capture touching down, then lifting onto the pile. `t` is from 0 to 1.
pub fn landing(t: f64) -> Pose {
    arrive(t, (0.34, 0.38), 0.58)
}

/// The shorter one, for captures less than a second apart.
pub fn dropping(t: f64) -> Pose {
    arrive(t, (0.0, 0.2), 0.4)
}

fn arrive(t: f64, seen: (f64, f64), down: f64) -> Pose {
    let pop = Ease(0.2, 1.5, 0.4, 1.0);
    let opacity = pop.between(seen.0, seen.1, t).min(1.0);
    if t < down {
        return [SPOT.0, SPOT.1, 0.0, 0.5 + 0.5 * pop.between(seen.0, down, t), opacity];
    }
    mix([SPOT.0, SPOT.1, 0.0, 1.0, 1.0], POSES[1], Ease(0.3, 1.7, 0.5, 1.0).between(down, 1.0, t))
}

/// A slip of text, or a capture with a problem, dropping onto the card.
pub fn note_drop(t: f64) -> Pose {
    let k = Ease(0.3, 1.5, 0.5, 1.0).at(t);
    let mut p = mix([-14.0, 27.0, 0.0, 0.6, 0.0], POSES[1], k);
    p[4] = p[4].clamp(0.0, 1.0);
    p
}

/// Grab Text: when the light starts down the picture, how long it takes, when the slip peels off
/// and when that's done.
pub const LIGHT: (f64, f64) = (0.42, 0.9);
const PEEL: (f64, f64) = (1.4, 0.5);
pub const SCANNED: f64 = PEEL.0 + PEEL.1;
/// Where the picture that's read lies, flat, from the front of the pile.
const FLAT: (f64, f64) = (-8.0, 19.0);

/// The picture that's read: it lands, waits for the light, and drops away.
pub fn photo(t: f64) -> Pose {
    let at = [FLAT.0, FLAT.1, 0.0, 1.0, 1.0];
    if t < 1.5 {
        let mut p = mix([FLAT.0, FLAT.1, 0.0, 0.55, 0.0], at, Ease(0.3, 1.5, 0.5, 1.0).between(0.0, 0.32, t));
        p[4] = p[4].min(1.0);
        return p;
    }
    mix(at, [-14.0, 64.0, 0.0, 0.94, 0.0], Ease(0.4, 0.0, 0.2, 1.0).between(1.5, 1.9, t))
}

/// The slip of text, coming off it onto the card.
pub fn peel(t: f64) -> Pose {
    let k = (t - PEEL.0) / PEEL.1;
    let flat = [FLAT.0, FLAT.1, 0.0, 1.0, 1.0];
    if k < 0.08 {
        return [FLAT.0, FLAT.1, 0.0, 1.0, if k < 0.0 { 0.0 } else { 1.0 }];
    }
    mix(flat, POSES[1], Ease(0.35, 1.3, 0.45, 1.0).between(0.08, 1.0, k))
}

/// The light: how far down the picture it is, and its opacity.
pub fn light(t: f64) -> (f64, f64) {
    let k = (t - LIGHT.0) / LIGHT.1;
    match k {
        ..0.0 | 1.0.. => (0.0, 0.0),
        ..0.08 => (8.0 * k / 0.08, k / 0.08),
        ..0.9 => (8.0 + 83.0 * (k - 0.08) / 0.82, 1.0),
        _ => (91.0 + 10.0 * (k - 0.9) / 0.1, 1.0 - (k - 0.9) / 0.1),
    }
}

/// The tangerine outline being drawn: its scale and opacity.
pub fn outline(t: f64) -> (f64, f64) {
    if t < 0.3 {
        (0.06 + 0.94 * Ease(0.3, 0.8, 0.3, 1.0).between(0.0, 0.3, t), 1.0)
    } else if t < 0.4 {
        (1.0 - 0.03 * EASE.between(0.3, 0.4, t), 1.0)
    } else {
        let k = EASE.between(0.4, 0.62, t);
        (0.97 + 0.03 * k, 1.0 - k)
    }
}

/// The glow round a new capture: its ring's opacity, then the soft part's blur, spread and
/// opacity, all with the whole thing's opacity in them.
pub fn glow(t: f64) -> (f64, f64, f64, f64) {
    let all = if t < 0.126 { t / 0.126 } else if t < 0.304 { 1.0 - 0.1 * (t - 0.126) / 0.178 } else { 0.9 * (1.0 - EASE_OUT.between(0.304, 1.0, t)) };
    let (a, b, k) = if t < 0.304 {
        ([0.4, 3.0, 0.0, 0.32], [0.25, 9.0, 2.0, 0.27], t / 0.304)
    } else {
        ([0.25, 9.0, 2.0, 0.27], [0.0, 18.0, 7.0, 0.08], EASE_OUT.between(0.304, 1.0, t))
    };
    let v: [f64; 4] = std::array::from_fn(|i| a[i] + (b[i] - a[i]) * k);
    (v[0] * all, v[1], v[2], v[3] * all)
}

/// Going through the pile: one continuous position that always comes to rest on a whole picture.
#[derive(Default)]
pub struct Browse {
    pub at: usize,
    pub pos: f64,
    pub gliding: bool,
    last: usize,
    goal: f64,
    from: f64,
    way: f64,
    count: u32,
    held: bool,
    clock: f64,
    settle_at: Option<f64>,
}

const PER_CARD: f64 = 92.0;
const GIVE: f64 = 0.14;

impl Browse {
    /// `last` is the furthest picture back.
    pub fn go(&mut self, at: usize, last: usize) {
        self.last = last;
        self.at = at.min(last);
        self.pos = self.at as f64;
        self.gliding = false;
        self.held = false;
        self.settle_at = None;
    }

    /// Stops where it was heading.
    pub fn rest(&mut self) {
        if self.gliding {
            self.go(self.goal.round().max(0.0) as usize, self.last);
        }
    }

    fn begin(&mut self, now: f64) {
        if self.gliding {
            return;
        }
        self.gliding = true;
        self.pos = self.at as f64;
        (self.goal, self.from, self.way, self.count, self.clock) = (self.pos, self.pos, 0.0, 0, now);
    }

    /// Follows the fingers by some points of scrolling.
    pub fn pull(&mut self, points: f64, now: f64) {
        if self.last < 1 || points == 0.0 {
            return;
        }
        self.begin(now);
        self.held = true;
        self.count += 1;
        let by = points / PER_CARD;
        if by.abs() > 0.001 {
            self.way = by.signum();
        }
        self.goal = (self.goal + by).clamp(-GIVE, self.last as f64 + GIVE);
        self.settle_at = Some(now + 0.085);
    }

    /// One picture older (1) or newer (-1).
    pub fn nudge(&mut self, by: f64, now: f64) {
        if self.last < 1 {
            return;
        }
        self.begin(now);
        self.held = false;
        self.settle_at = None;
        self.goal = (self.goal.round() + by).clamp(0.0, self.last as f64);
    }

    fn settle(&mut self) {
        self.held = false;
        self.settle_at = None;
        let near = self.goal.round();
        let to = if self.count <= 2 && (self.goal - self.from).abs() < 1.0 && self.way != 0.0 {
            self.from + self.way
        } else if (self.goal - near).abs() < 0.12 {
            near
        } else if self.way > 0.0 {
            (self.goal - 0.12).ceil()
        } else {
            (self.goal + 0.12).floor()
        };
        self.goal = to.clamp(0.0, self.last as f64);
    }

    /// Moves it on to `now`. `still`: with Reduce Motion it jumps.
    pub fn step(&mut self, now: f64, still: bool) {
        if !self.gliding {
            return;
        }
        if self.settle_at.is_some_and(|t| now >= t) {
            self.settle();
        }
        let dt = (now - self.clock).clamp(0.0, 0.04);
        self.clock = now;
        let k = if still { 1.0 } else { 1.0 - (-dt / if self.held { 0.032 } else { 0.075 }).exp() };
        self.pos += (self.goal - self.pos) * k;
        if !self.held && (self.goal - self.pos).abs() < 0.004 {
            self.go(self.goal as usize, self.last);
        }
    }
}

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Tear {
    None,
    Bottom,
    Right,
}

#[derive(Clone, Copy, Debug)]
pub struct Fit {
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
    pub blur: bool,
    pub tear: Tear,
}

/// How a capture of w × h pixels sits on a picture of cw × ch points.
pub fn fit_shape(w: f64, h: f64, cw: f64, ch: f64, per_point: f64) -> Fit {
    let ratio = w / h;
    let most = 2.0 * w / per_point;
    let full = cw.max(ch * ratio);
    if (1.3..=2.0).contains(&ratio) && most >= full {
        return Fit { x: (cw - full) / 2.0, y: 0.0, w: full, h: full / ratio, blur: false, tear: Tear::None };
    }
    if ratio < 0.25 {
        let width = (0.55 * cw).min(most);
        if width / ratio > ch {
            return Fit { x: (cw - width) / 2.0, y: 0.0, w: width, h: width / ratio, blur: true, tear: Tear::Bottom };
        }
    }
    if ratio > 6.0 {
        let height = (0.28 * ch).min(most / ratio);
        if height * ratio > cw {
            return Fit { x: 0.0, y: (ch - height) / 2.0, w: height * ratio, h: height, blur: true, tear: Tear::Right };
        }
    }
    let width = cw.min(ch * ratio).min(most);
    Fit { x: (cw - width) / 2.0, y: (ch - width / ratio) / 2.0, w: width, h: width / ratio, blur: true, tear: Tear::None }
}

/// The torn edge: how far each point along it is from the untorn side. The same every time for a
/// capture, and the same as in the menu.
pub fn torn_edge(along: f64, deep: f64, seed: u64) -> Vec<(f64, f64)> {
    let mut a = (seed as u32).wrapping_add(1).wrapping_mul(0x9e37_79b1);
    let mut roll = move || {
        a = a.wrapping_add(0x6d2b_79f5);
        let mut t = (a ^ (a >> 15)).wrapping_mul(1 | a);
        t = t.wrapping_add((t ^ (t >> 7)).wrapping_mul(61 | t)) ^ t;
        (t ^ (t >> 14)) as f64 / 4_294_967_296.0
    };
    let (mut out, mut at, mut high) = (Vec::new(), 0.0, false);
    while at < along {
        out.push((at, deep - 9.0 + if high { 3.0 } else { -3.0 } * (0.35 + 0.65 * roll())));
        at += 4.5 + roll() * 4.5;
        high = !high;
    }
    out.push((along, deep - 9.0));
    out
}

/// Which way an arrow key goes: up or right is older (1), down or left is newer (-1). The older
/// cards lie up and to the right, behind the front one.
pub fn arrow(name: &str) -> f64 {
    if matches!(name, "ArrowUp" | "ArrowRight") { 1.0 } else { -1.0 }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn near(a: f64, b: f64) -> bool {
        (a - b).abs() < 0.002
    }

    #[test]
    fn eases_like_css() {
        assert!(near(EASE.at(0.5), 0.8024) && near(EASE_OUT.at(0.5), 0.6846));
        assert!(Ease(0.3, 1.7, 0.5, 1.0).at(0.4) > 1.0, "it overshoots");
        assert_eq!((EASE.at(-1.0), EASE.at(2.0)), (0.0, 1.0));
    }

    #[test]
    fn captures_end_up_at_the_front() {
        for p in [landing(1.0), dropping(1.0), note_drop(1.0), peel(SCANNED), pose_at(0.0)] {
            assert!(p.iter().zip(POSES[1]).all(|(a, b)| near(*a, b)));
        }
        assert_eq!(landing(0.2)[4], 0.0);
        assert!(peel(1.0)[4] == 0.0 && near(photo(1.0)[4], 1.0) && near(photo(SCANNED)[4], 0.0));
        assert!(light(0.4).1 == 0.0 && near(light(0.861).0, 49.5) && light(1.4).1 == 0.0);
        assert!(near(outline(1.0).1, 0.0) && near(glow(0.0).0, 0.0) && near(glow(1.0).3, 0.0));
    }

    #[test]
    fn scrolling_rests_on_a_whole_picture() {
        let run = |b: &mut Browse, mut t: f64| {
            while b.gliding {
                t += 0.016;
                b.step(t, false);
                assert!(t < 5.0);
            }
        };
        let mut b = Browse::default();
        b.go(0, 3);
        b.pull(20.0, 0.0);
        run(&mut b, 0.0);
        assert_eq!(b.at, 1, "a flick is one");
        for _ in 0..30 {
            b.pull(40.0, 0.0);
        }
        assert!(b.goal <= 3.0 + GIVE);
        run(&mut b, 0.0);
        assert_eq!(b.at, 3);
        b.nudge(1.0, 0.0);
        run(&mut b, 0.0);
        assert_eq!(b.at, 3, "the end");
        b.nudge(-1.0, 0.0);
        run(&mut b, 0.0);
        assert_eq!((b.at, b.pos), (2, 2.0));
    }

    #[test]
    fn arrows_go_the_way_they_point() {
        let mut b = Browse::default();
        b.go(0, 3);
        let mut fronts = vec![];
        for key in ["ArrowDown", "ArrowUp", "ArrowUp", "ArrowDown", "ArrowRight", "ArrowLeft"] {
            b.nudge(arrow(key), 0.0);
            let mut t = 0.0;
            while b.gliding {
                t += 0.016;
                b.step(t, false);
                assert!(t < 5.0);
            }
            fronts.push(b.at);
        }
        assert_eq!(fronts, [0, 1, 2, 1, 2, 1], "0 is the newest");
    }

    #[test]
    fn every_shape_fits() {
        let f = |w, h| fit_shape(w, h, 168.0, 104.0, 2.0);
        assert!(!f(1440.0, 900.0).blur && f(1440.0, 900.0).w >= 168.0);
        assert_eq!((f(1200.0, 5400.0).tear, f(1400.0, 64.0).tear, f(390.0, 844.0).tear), (Tear::Bottom, Tear::Right, Tear::None));
        assert_eq!(f(40.0, 30.0).w, 40.0);
        let edge = torn_edge(168.0, 104.0, 7);
        assert_eq!(edge, torn_edge(168.0, 104.0, 7));
        assert!(edge.iter().all(|(_, d)| (91.9..=98.1).contains(d)));
    }
}
