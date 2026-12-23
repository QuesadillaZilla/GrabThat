// Tiny SVG previews for the Quick Styles gallery (60×40 view box).

import { fontCss, inkOn, type Head } from "./doc";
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

const svg = (body: Raw) => m`<svg viewBox="0 0 60 40" width="60" height="40" aria-hidden="true">${body}</svg>`.html;

/** How bright a color is, from 0 (black) to 1 (white). */
function brightness(hex: string): number {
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
      ? [v.color]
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
  switch (tool) {
    case "area":
      return "";
    case "arrow":
    case "line": {
      const st = s as Styles["arrow"];
      const w = Math.min(st.width, 7) * 0.7;
      const x1 = 8;
      const x2 = 52;
      const y = 20;
      const body = st.taper
        ? m`<path d="M${x1} ${y - w * 0.15} L${x2 - 8} ${y - w * 0.6} L${x2 - 8} ${y + w * 0.6} L${x1} ${y + w * 0.15}Z" fill="${st.color}"/>`
        : m`<path d="M${x1 + (st.start !== "none" ? 3 : 0)} ${y} L${x2 - (st.end === "arrow" || st.end === "triangle" ? 6 : 0)} ${y}" stroke="${st.color}" stroke-width="${w}" ${dashAttr(st.dash, w)}/>`;
      return svg(cat(body, head(st.end, x2, y, 1, w, st.color), head(st.start, x1, y, -1, w, st.color)));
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
        m`${bg}<text x="30" y="27" text-anchor="middle" font-size="18" font-family="${fontCss(st.font)}" font-weight="${st.bold ? 700 : 400}" font-style="${st.italic ? "italic" : "normal"}" fill="${st.color}" ${stroke}>Aa</text>`,
      );
    }
    case "callout": {
      const st = s as Styles["callout"];
      // Like the editor: every part's outline (at double width) first, then every part's fill
      // over it, so the bubble and its tail read as one outlined shape with no seam between.
      const rx = st.shape === "pill" ? 10 : st.shape === "rect" ? 1 : st.shape === "oval" ? 20 : 5;
      const parts = cat(
        st.shape === "oval" ? m`<ellipse cx="34" cy="16" rx="20" ry="11"/>` : m`<rect x="14" y="5" width="40" height="21" rx="${Math.min(rx, 10.5)}"/>`,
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
      return svg(m`${order}<text x="34" y="20.5" text-anchor="middle" font-size="11" font-weight="700" font-family="${fontCss(st.font)}" fill="${st.textColor}">A</text>`);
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
            : m`<rect x="6" y="13" width="48" height="14" fill="${st.color}" opacity="0.8"/>`;
      return svg(m`${mark}<text x="30" y="24" text-anchor="middle" font-size="9" fill="#1C1C1E">Text</text>`);
    }
    case "blur": {
      const st = s as Styles["blur"];
      if (st.mode === "solid") return svg(m`<rect x="8" y="12" width="44" height="16" rx="2" fill="${st.color}" stroke="#636366"/>`);
      if (st.mode === "blur") return svg(m`<rect x="8" y="12" width="44" height="16" rx="3" fill="#8E8E93" opacity="0.6" filter="blur(2px)"/>`);
      if (st.mode === "noise") {
        const shades = ["#3A3A3C", "#C7C7CC", "#AEAEB2", "#E5E5EA", "#636366"];
        const mix: Raw[] = [];
        for (let i = 0; i < 44; i++) mix.push(m`<rect x="${8 + (i % 11) * 4}" y="${12 + Math.floor(i / 11) * 4}" width="4.1" height="4.1" fill="${shades[(i * i + i * 3) % 5]}"/>`);
        return svg(cat(...mix));
      }
      const cells: Raw[] = [];
      for (let i = 0; i < 6; i++)
        for (let j = 0; j < 2; j++) cells.push(m`<rect x="${8 + i * 7.3}" y="${12 + j * 8}" width="7.3" height="8" fill="${(i + j) % 2 ? "#8E8E93" : "#C7C7CC"}"/>`);
      return svg(cat(...cells));
    }
    case "spotlight": {
      const st = s as Styles["spotlight"];
      const hole = st.shape === "ellipse" ? m`<ellipse cx="30" cy="20" rx="13" ry="9" fill="#C7C7CC"/>` : m`<rect x="18" y="11" width="24" height="18" rx="${st.shape === "rounded" ? 4 : 0}" fill="#C7C7CC"/>`;
      return svg(m`<rect x="4" y="4" width="52" height="32" rx="3" fill="#C7C7CC"/><rect x="4" y="4" width="52" height="32" rx="3" fill="${st.dim}" opacity="${st.dimOpacity}"/>${hole}`);
    }
    case "magnify": {
      const st = s as Styles["magnify"];
      const view =
        st.shape === "circle"
          ? m`<circle cx="38" cy="20" r="13" fill="#C7C7CC" stroke="${st.color === "#FFFFFF" ? "#E5E5EA" : st.color}" stroke-width="2.4"/>`
          : m`<rect x="25" y="7" width="26" height="26" rx="3" fill="#C7C7CC" stroke="${st.color}" stroke-width="2.4"/>`;
      const src = m`<circle cx="13" cy="24" r="5" fill="none" stroke="#8E8E93" stroke-dasharray="2 2"/>`;
      const lines = st.connect ? m`<path d="M14 19 L34 8 M15 29 L34 32" stroke="#8E8E93" stroke-width="0.8"/>` : none;
      return svg(cat(src, lines, view, m`<text x="38" y="24" text-anchor="middle" font-size="11" font-weight="700" fill="#1C1C1E">${st.zoom}×</text>`));
    }
    case "stamp":
      return svg(none);
  }
}

function headAt(kind: Head, x: number, y: number, color: string): Raw {
  if (kind === "none") return none;
  if (kind === "circle" || kind === "ring") return m`<circle cx="${x}" cy="${y}" r="2.6" fill="${color}"/>`;
  return m`<path d="M${x} ${y} L${x + 1} ${y - 6} L${x + 6} ${y - 1}Z" fill="${color}"/>`;
}
