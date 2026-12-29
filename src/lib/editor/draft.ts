// What a drag with a drawing tool makes: the annotation, before it's added. Used for the
// preview while dragging and for the real thing on release.

import { dragRect, snapAngle, type Ann, type CalloutAnn, type Rect, type Tool } from "./doc";
import { fromRows } from "./region";
import { fitCallout } from "./render";
import type { Styles } from "./styles";

export type DraftEnv = {
  styles: Styles;
  /** Image pixels per point. */
  px: number;
  /** The image (or its crop), for placing a magnified view beside its source. */
  frame: Rect;
  /** Keeps a blur on the page. */
  clamp: (r: Rect) => Rect;
  /** Strips over the words a drag goes over, when following the text and there are some. */
  strips?: (p: P, q: P) => Rect[] | null;
};

type P = { x: number; y: number };

/** The annotation a drag from (x0,y0) to p would make with `kind`, if any. */
export function draft(kind: Tool, x0: number, y0: number, p: P, shift: boolean, points: number[] | undefined, env: DraftEnv): Ann | null {
  const { styles, px, frame } = env;
  const id = "draft";
  const min = 3 * px;
  const L = (v: number) => v * px;
  const lines = () => {
    const found = Math.hypot(p.x - x0, p.y - y0) < min ? null : env.strips?.({ x: x0, y: y0 }, p);
    return found && fromRows(found);
  };
  switch (kind) {
    case "arrow":
    case "stack":
    case "line": {
      const s = styles[kind];
      const e = shift ? snapAngle(x0, y0, p.x, p.y) : p;
      if (Math.hypot(e.x - x0, e.y - y0) < min) return null;
      return { id, type: "line", x1: x0, y1: y0, x2: e.x, y2: e.y, cx: null, cy: null, ...s, width: L(s.width), size: L(s.size) };
    }
    case "shape": {
      const s = styles.shape;
      if (s.shape === "polygon") return null;
      const r = dragRect(x0, y0, p.x, p.y, shift);
      if (r.w < min || r.h < min) return null;
      return { id, type: "shape", ...r, points: [], rotation: 0, ...s, width: L(s.width) };
    }
    case "highlighter": {
      const s = styles.highlighter;
      const mark = (pts: number[]): Ann => ({ id, type: "pen", points: pts, color: s.color, width: L(s.width), dash: "solid", opacity: 1, shadow: false, highlight: true });
      if (s.draw === "pen") return points && points.length >= 4 ? mark(points) : null;
      if (s.draw === "line") {
        // A straight highlight: a two-point stroke; Shift keeps it to 45° steps.
        const e = shift ? snapAngle(x0, y0, p.x, p.y, 45) : p;
        return Math.hypot(e.x - x0, e.y - y0) < min ? null : mark([x0, y0, e.x, e.y]);
      }
      const f = lines();
      if (f) return { id, type: "highlight", ...f, color: s.color, shape: s.shape };
      const r = dragRect(x0, y0, p.x, p.y);
      if (r.w < min || r.h < min) return null;
      return { id, type: "highlight", ...r, color: s.color, shape: s.shape };
    }
    case "pen": {
      const s = styles.pen;
      return points && points.length >= 4 ? { id, type: "pen", points, ...s, width: L(s.width), highlight: false } : null;
    }
    case "blur": {
      const f = lines();
      if (f) return { id, type: "blur", ...f, ...styles.blur };
      const r = env.clamp(dragRect(x0, y0, p.x, p.y));
      if (r.w < min || r.h < min) return null;
      return { id, type: "blur", ...r, ...styles.blur };
    }
    case "spotlight": {
      const f = lines();
      if (f) return { id, type: "spotlight", ...f, ...styles.spotlight };
      const r = dragRect(x0, y0, p.x, p.y, shift);
      if (r.w < min || r.h < min) return null;
      return { id, type: "spotlight", ...r, ...styles.spotlight };
    }
    case "magnify": {
      const r = dragRect(x0, y0, p.x, p.y, true);
      if (r.w < min * 2) return null;
      const s = styles.magnify;
      const sr = r.w / 2;
      const sx = r.x + sr;
      const sy = r.y + sr;
      // Put the magnified view beside the source, on whichever side has room.
      const R = sr * s.zoom;
      const gap = 40 * px;
      const right = sx + sr + gap + R * 2 < frame.x + frame.w;
      const x = right ? sx + sr + gap + R : sx - sr - gap - R;
      const y = Math.min(Math.max(sy - R * 0.4, frame.y + R), frame.y + frame.h - R);
      return { id, type: "magnify", sx, sy, sr, x, y, ...s, width: L(s.width) };
    }
    case "callout": {
      const s = styles.callout;
      const moved = Math.hypot(p.x - x0, p.y - y0) > 12 * px;
      // Without a tail there's nothing to point at, so it goes where you click. It still gets a
      // tip, below and to the left, for if a tail is turned on later.
      const bare = s.tail === "none";
      const c = moved || bare ? p : { x: x0 + 70 * px, y: y0 - 70 * px };
      const tip = bare ? { x: c.x - 70 * px, y: c.y + 70 * px } : { x: x0, y: y0 };
      const base: CalloutAnn = { id, type: "callout", x: 0, y: 0, w: 0, h: 0, text: "", tails: [tip], ...s, size: L(s.size), width: L(s.width), space: L(s.space) };
      const size = fitCallout({ ...base, text: "Text" }, px);
      return { ...base, ...size, x: c.x - size.w / 2, y: c.y - size.h / 2 };
    }
  }
  return null;
}
