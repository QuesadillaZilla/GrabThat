// The pictures of the Quick Styles: most are drawn in a box of 60 by 40, trimmed to what's in it.

import { fontCss, hasLabel, inkOn, type Head } from "./doc";
import type { StyledTool, Styles } from "./styles";

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/** Markup built here, which `m` puts in as it is. */
class Raw {
  readonly html: string;
  constructor(html: string) {
    this.html = html;
  }
  toString() {
    return this.html;
  }
}
/** Builds markup with every value put in escaped, so a colour or font from saved styles can't
 *  break out of its attribute (this goes into the page with {@html}). Markup made by `m`
 *  itself goes in as it is. */
function m(parts: TemplateStringsArray, ...values: unknown[]): Raw {
  let out = parts[0];
  values.forEach((v, i) => (out += (v instanceof Raw ? v.html : esc(String(v ?? ""))) + parts[i + 1]));
  return new Raw(out);
}
const none = new Raw("");
const cat = (...parts: Raw[]) => new Raw(parts.map((p) => p.html).join(""));

const dashAttr = (dash: string, w: number) =>
  dash === "dash" ? m`stroke-dasharray="${w * 2.4} ${w * 1.8}"` : dash === "dot" ? m`stroke-dasharray="0.1 ${w * 2}" stroke-linecap="round"` : new Raw('stroke-linecap="round"');

function head(kind: Head, x: number, y: number, dir: 1 | -1, w: number, color: string): Raw {
  const L = Math.max(w * 3, 8);
  const bx = x - dir * L;
  switch (kind) {
    case "arrow":
      return m`<path d="M${x} ${y} L${bx} ${y - L * 0.6} L${x - dir * L * 0.7} ${y} L${bx} ${y + L * 0.6}Z" fill="${color}"/>`;
    case "triangle":
      return m`<path d="M${x} ${y} L${bx} ${y - L * 0.55} L${bx} ${y + L * 0.55}Z" fill="${color}"/>`;
    case "open":
      return m`<path d="M${bx} ${y - L * 0.6} L${x} ${y} L${bx} ${y + L * 0.6}" fill="none" stroke="${color}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
    case "circle":
      return m`<circle cx="${x}" cy="${y}" r="${Math.max(w * 1.4, 3)}" fill="${color}"/>`;
    case "ring":
      return m`<circle cx="${x}" cy="${y}" r="${Math.max(w * 1.3, 3)}" fill="none" stroke="${color}" stroke-width="${Math.max(1.2, w * 0.6)}"/>`;
    case "square": {
      const s = Math.max(w * 1.4, 3);
      return m`<rect x="${x - s}" y="${y - s}" width="${s * 2}" height="${s * 2}" fill="${color}"/>`;
    }
    case "diamond": {
      const s = Math.max(w * 1.8, 4);
      return m`<path d="M${x + s} ${y} L${x} ${y - s * 0.7} L${x - s} ${y} L${x} ${y + s * 0.7}Z" fill="${color}"/>`;
    }
    case "bar": {
      const s = Math.max(w * 2.2, 5);
      return m`<path d="M${x} ${y - s} L${x} ${y + s}" stroke="${color}" stroke-width="${Math.max(1.2, w * 0.8)}"/>`;
    }
  }
  return none;
}

/** The callouts that aren't boxes. */
const CALL: Partial<Record<string, string>> = {
  cloud: "M51.2 18.8 A4.0 4.0 0 0 1 45.6 23.3 A5.3 5.3 0 0 1 36.3 25.4 A5.6 5.6 0 0 1 26.3 24.6 A4.7 4.7 0 0 1 18.7 21.0 A3.3 3.3 0 0 1 16.0 15.9 A3.3 3.3 0 0 1 19.0 10.7 A4.8 4.8 0 0 1 26.8 7.3 A5.6 5.6 0 0 1 36.8 6.6 A5.3 5.3 0 0 1 46.0 8.9 A3.9 3.9 0 0 1 51.3 13.5 A3.0 3.0 0 0 1 51.2 18.8Z",
  burst: "M34.0 1.5 L38.0 5.9 L44.5 3.4 L45.0 8.6 L52.2 8.7 L49.0 13.3 L55.0 16.0 L49.0 18.7 L52.2 23.2 L45.0 23.4 L44.5 28.6 L38.0 26.1 L34.0 30.5 L30.0 26.1 L23.5 28.6 L23.0 23.4 L15.8 23.3 L19.0 18.7 L13.0 16.0 L19.0 13.3 L15.8 8.7 L23.0 8.6 L23.5 3.4 L30.0 5.9Z",
  sign: "M14 8 L42 8 L42 3 L56 16 L42 29 L42 24 L14 24Z",
  folded: "M17 5 L51 5 Q52 5 52 6 L52 17.5 L43.5 26 L17 26 Q16 26 16 25 L16 6 Q16 5 17 5Z",
};
/** The part of the box each tool's pictures take up. */
const TRIM: Partial<Record<StyledTool, string>> = {
  callout: "6 1 52 38",
  shape: "5 4 50 32",
  arrow: "5 9 50 22",
  line: "5 9 50 22",
  text: "8 6 44 28",
  step: "8 5 44 34",
  pen: "5 5 50 28",
  highlighter: "3 8 54 24",
};
/** Tools whose styles are told by what they do to a picture: theirs are little scenes. */
export const SCENES: readonly StyledTool[] = ["spotlight", "magnify"];

let made = 0;
/** A scene with round corners. `body` gets a name for its masks and filters that no other has. */
function scene(w: number, h: number, body: (id: string) => Raw): string {
  const id = `scene${++made}`;
  return m`<svg viewBox="0 0 ${w} ${h}" aria-hidden="true"><defs><clipPath id="${id}"><rect width="${w}" height="${h}" rx="6"/></clipPath></defs><g clip-path="url(#${id})">${body(id)}</g></svg>`.html;
}

/** How bright a color is, from 0 (black) to 1 (white). */
export function brightness(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => (parseInt(hex.slice(i, i + 2), 16) / 255) ** 2.2);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** A look drawn only in near-white or near-black can vanish on the panel: which it is, so its
 *  preview can have an edge. */
export function faint(tool: StyledTool, s: Styles[StyledTool]): "pale" | "dark" | null {
  const v = s as Record<string, unknown>;
  const edge = Number(v.width) > 0 ? v.color : null;
  const seen =
    tool === "arrow" || tool === "line" || tool === "pen"
      ? [v.color, hasLabel(v) && v.label !== "words" ? v.fill : null]
      : tool === "shape" || tool === "callout"
        ? [v.fill, edge]
        : tool === "text"
          ? [v.color, v.bg, Number(v.outlineWidth) > 0 ? v.outline : null]
          : [];
  const all = seen.filter((c): c is string => typeof c === "string" && /^#[0-9a-f]{6}/i.test(c)).map(brightness);
  if (!all.length) return null;
  return all.every((b) => b > 0.85) ? "pale" : all.every((b) => b < 0.03) ? "dark" : null;
}

/** A Quick Style's preview: `s` is that tool's style (the Quick Style over the current one). */
export function quickSvg(tool: StyledTool, s: Styles[StyledTool]): string {
  const svg = (body: Raw) => m`<svg viewBox="${TRIM[tool] ?? "0 0 60 40"}" aria-hidden="true">${body}</svg>`.html;
  switch (tool) {
    case "area":
    case "fill":
      return "";
    case "arrow":
    case "stack":
    case "line": {
      const st = s as Styles["arrow"];
      const named = hasLabel(st);
      const w = named ? 2.4 : Math.min(st.width, 7) * 0.7;
      const x1 = 8;
      const x2 = 52;
      const y = 20;
      const words = [...(st.text ?? "").trim()];
      const says = words.length > 3 ? `${words.slice(0, 3).join("")}…` : words.join("");
      const half = named ? Math.min(13, Math.max(6.9, [...says].length * 2.4 + (st.label === "pill" ? 4.4 : 2.9))) : 0;
      const box = named && st.label !== "words" ? m`<rect x="${30 - half}" y="13.1" width="${half * 2}" height="13.8" rx="${st.label === "pill" ? 6.9 : st.label === "square" ? 0.4 : 2}" fill="${st.fill ?? st.color}"/>` : none;
      const ink = st.textColor ?? (st.label === "words" ? st.color : inkOn(st.fill ?? st.color));
      const label = named ? m`${box}<text x="30" y="22.7" text-anchor="middle" font-size="7.4" font-family="${fontCss(st.font)}" font-weight="${st.bold ? 700 : 400}" font-style="${st.italic ? "italic" : "normal"}" fill="${ink}">${says}</text>` : none;
      const gap = named && st.label === "words" ? ` H${30 - half} M${30 + half} ${y}` : "";
      const body = st.taper && !gap
        ? m`<path d="M${x1} ${y - w * 0.15} L${x2 - 8} ${y - w * 0.6} L${x2 - 8} ${y + w * 0.6} L${x1} ${y + w * 0.15}Z" fill="${st.color}"/>`
        : m`<path d="M${x1 + (st.start === "none" || st.start === "bar" ? 0 : 3)} ${y}${gap} L${x2 - (st.end === "arrow" || st.end === "triangle" ? 6 : st.end === "bar" ? 1 : 0)} ${y}" stroke="${st.color}" stroke-width="${w}" ${dashAttr(st.dash, w)}/>`;
      return svg(cat(body, head(st.end, x2, y, 1, w, st.color), head(st.start, x1, y, -1, w, st.color), label));
    }
    case "shape": {
      const st = s as Styles["shape"];
      const w = Math.min(st.width, 5) * 0.7;
      const look = m`fill="${st.fill ?? "none"}" stroke="${st.width > 0 ? st.color : "none"}" stroke-width="${w}" ${dashAttr(st.dash, w)}`;
      if (st.shape === "ellipse") return svg(m`<ellipse cx="30" cy="20" rx="22" ry="13" ${look}/>`);
      if (st.shape === "polygon") return svg(m`<path d="M30 6 L52 18 L44 34 L16 34 L8 18Z" ${look} stroke-linejoin="round"/>`);
      return svg(m`<rect x="8" y="7" width="44" height="26" rx="${st.shape === "rounded" ? 5 : 0}" ${look}/>`);
    }
    case "text": {
      const st = s as Styles["text"];
      const bg = st.bg ? m`<rect x="10" y="8" width="40" height="24" rx="5" fill="${st.bg}"/>` : none;
      const stroke = st.outline && st.outlineWidth > 0 ? m`stroke="${st.outline}" stroke-width="${Math.min(st.outlineWidth, 3)}" paint-order="stroke" stroke-linejoin="round"` : none;
      return svg(
        m`${bg}<text x="30" y="27" text-anchor="middle" font-size="18" font-family="${fontCss(st.font)}" font-weight="${st.bold ? 700 : 400}" font-style="${st.italic ? "italic" : "normal"}" text-decoration="${st.strike ? "line-through" : "none"}" fill="${st.color}" ${stroke}>Aa</text>`,
      );
    }
    case "callout": {
      const st = s as Styles["callout"];
      // Like the editor: every part's outline (at double width) first, then every part's fill
      // over it, so the bubble and its tail read as one outlined shape with no seam between.
      const rx = st.shape === "pill" ? 10 : st.shape === "rect" ? 1 : st.shape === "oval" ? 20 : 5;
      const parts = cat(
        CALL[st.shape] ? m`<path d="${CALL[st.shape]}"/>` : st.shape === "oval" ? m`<ellipse cx="34" cy="16" rx="20" ry="11"/>` : m`<rect x="14" y="5" width="40" height="21" rx="${Math.min(rx, 10.5)}"/>`,
        st.tail === "wedge" ? m`<path d="M20 14 L10 36 L34 16Z"/>` : none,
        st.tail === "bubbles" ? m`<circle cx="18" cy="29" r="3"/><circle cx="12" cy="35" r="1.8"/>` : none,
      );
      const edge = st.width > 0 ? m`<g fill="${st.color}" stroke="${st.color}" stroke-width="3.2" stroke-linejoin="round">${parts}</g>` : none;
      let line = none;
      if (st.tail === "line") {
        const c = st.width > 0 ? st.color : st.fill;
        line = cat(m`<path d="M26 20 L11 34" stroke="${c}" stroke-width="2" stroke-linecap="round"/>`, headAt(st.head, 10, 35, c));
      }
      const order = cat(line, edge, m`<g fill="${st.fill}">${parts}</g>`);
      // Without a tail, the bubble sits in the middle.
      return svg(m`<g transform="translate(${st.tail === "none" ? "-4 4.5" : "0 0"})">${order}${st.shape === "folded" ? m`<path d="M52 17.5 L44.5 17.5 Q43.5 17.5 43.5 18.5 L43.5 26Z" fill="#000" opacity="0.12"/>` : none}<text x="${st.shape === "sign" ? 31 : 34}" y="20.5" text-anchor="middle" font-size="11" font-weight="700" font-family="${fontCss(st.font)}" fill="${st.textColor}">A</text></g>`);
    }
    case "step": {
      const st = s as Styles["step"];
      const label = st.seq === "123" ? "1" : st.seq === "ABC" ? "A" : "a";
      const shape =
        st.shape === "square"
          ? m`<rect x="19" y="9" width="22" height="22" rx="6" fill="${st.color}" stroke="#fff" stroke-width="2"/>`
          : st.shape === "pin"
            ? m`<path d="M30 37 L22.5 26 A11 11 0 1 1 37.5 26Z" fill="${st.color}" stroke="#fff" stroke-width="2" stroke-linejoin="round"/>`
            : m`<circle cx="30" cy="20" r="11.5" fill="${st.color}" stroke="#fff" stroke-width="2"/>`;
      const ty = st.shape === "pin" ? 22.5 : 24.5;
      return svg(m`${shape}<text x="30" y="${ty}" text-anchor="middle" font-size="12" font-weight="700" fill="${st.textColor ?? inkOn(st.color)}">${label}</text>`);
    }
    case "pen": {
      const st = s as Styles["pen"];
      return svg(m`<path d="M8 28 C18 6 26 34 36 16 S48 10 52 18" fill="none" stroke="${st.color}" stroke-width="3" ${dashAttr(st.dash, 3)}/>`);
    }
    case "highlighter": {
      const st = s as Styles["highlighter"];
      const mark =
        st.draw === "pen"
          ? m`<path d="M8 24 C20 18 34 28 52 20" fill="none" stroke="${st.color}" stroke-width="9" stroke-linecap="round" opacity="0.8"/>`
          : st.draw === "line"
            ? m`<path d="M8 21 L52 21" fill="none" stroke="${st.color}" stroke-width="9" stroke-linecap="round" opacity="0.8"/>`
            : st.shape === "ellipse"
              ? m`<ellipse cx="30" cy="20" rx="25" ry="10" fill="${st.color}" opacity="0.8"/>`
              : m`<rect x="6" y="13" width="48" height="14" rx="${st.shape === "rounded" ? 4 : 0}" fill="${st.color}" opacity="0.8"/>`;
      return svg(m`${mark}<text x="30" y="24" text-anchor="middle" font-size="9" fill="#1C1C1E">Text</text>`);
    }
    case "spotlight": {
      const st = s as Styles["spotlight"];
      const [w, h, x, y] = [126, 54, 63, 27];
      const cards = cat(
        m`<rect width="${w}" height="${h}" fill="#e9edf6"/>`,
        ...["#ff9f0a", "#0a84ff", "#30b85a"].map(
          (c, i) =>
            m`<g transform="translate(${8 + i * 39} 11)"><rect width="32" height="32" rx="4" fill="#fff"/><rect x="5" y="5" width="22" height="13" rx="2" fill="${c}"/><rect x="5" y="22" width="22" height="2.5" rx="1.2" fill="#7b8396"/><rect x="5" y="26.5" width="14" height="2" rx="1" fill="#b4bac7"/></g>`,
        ),
      );
      const hole = st.shape === "ellipse" ? m`<ellipse cx="${x}" cy="${y}" rx="27" ry="24"/>` : m`<rect x="${x - 21}" y="${y - 21}" width="42" height="42" rx="${st.shape === "rounded" ? 7 : 0}"/>`;
      return scene(
        w,
        h,
        (id) => m`<defs><clipPath id="${id}h">${hole}</clipPath><filter id="${id}b"><feGaussianBlur stdDeviation="${Math.min(st.blur, 12) * 0.3}"/></filter></defs><g${st.blur ? m` filter="url(#${id}b)"` : none}>${cards}</g><rect width="${w}" height="${h}" fill="${st.dim}" opacity="${st.dimOpacity}"/><g clip-path="url(#${id}h)">${cards}</g>`,
      );
    }
    case "magnify": {
      const st = s as Styles["magnify"];
      const [w, h, x, y, r] = [82, 54, 54, 24, 19];
      const [sx, sy, sr] = [18, h - 13, r / st.zoom];
      const square = st.shape === "square";
      const page = m`<rect width="${w}" height="${h}" fill="#f4f5f8"/><text x="18" y="${h - 9.5}" text-anchor="middle" font-size="10" font-weight="700" fill="#1c1c1e">Aa</text><rect x="8" y="8" width="26" height="4" rx="2" fill="#8d95a8"/><rect x="8" y="16" width="20" height="3" rx="1.5" fill="#b4bac7"/><rect x="32" y="${h - 9}" width="40" height="3" rx="1.5" fill="#b4bac7"/>`;
      const at = (cx: number, cy: number, k: number, look: Raw) => (square ? m`<rect x="${cx - k}" y="${cy - k}" width="${2 * k}" height="${2 * k}" rx="${k * 0.16}" ${look}/>` : m`<circle cx="${cx}" cy="${cy}" r="${k}" ${look}/>`);
      const lines = st.connect ? m`<path d="M${sx - 2} ${sy - sr}L${x - 8} ${y - r + 2}M${sx + 4} ${sy + sr - 1}L${x + 6} ${y + r - 1}" stroke="${st.color}" stroke-width="1.2"/>` : none;
      return scene(
        w,
        h,
        (id) =>
          m`<defs><clipPath id="${id}v">${at(x, y, r, none)}</clipPath><filter id="${id}s" x="-40%" y="-40%" width="180%" height="200%"><feDropShadow dx="0" dy="1" stdDeviation="1.5" flood-color="#000" flood-opacity="0.45"/></filter></defs>${page}<rect width="${w}" height="${h}" fill="#20242e" opacity="0.22"/>${lines}${at(sx, sy, sr, m`fill="none" stroke="${st.color}" stroke-width="1.5"`)}<g clip-path="url(#${id}v)"><g transform="translate(${x} ${y}) scale(${st.zoom}) translate(${-sx} ${-sy})">${page}</g></g>${at(x, y, r, m`fill="none" stroke="${st.color}" stroke-width="3" filter="url(#${id}s)"`)}`,
      );
    }
    case "blur":
    case "stamp":
      return svg(none);
  }
}

function headAt(kind: Head, x: number, y: number, color: string): Raw {
  if (kind === "none") return none;
  if (kind === "circle" || kind === "ring") return m`<circle cx="${x}" cy="${y}" r="2.6" fill="${color}"/>`;
  return m`<path d="M${x} ${y} L${x + 1} ${y - 6} L${x + 6} ${y - 1}Z" fill="${color}"/>`;
}
