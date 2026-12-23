// Little pictures for the Properties panel's dropdowns: line styles, arrowheads and shapes.
// Drawn in currentColor so they follow the panel's text colour.

import type { Dash, Head } from "../doc";

export type Choice = { id: string; label: string; svg: string };

const svg = (w: number, h: number, body: string) =>
  `<svg viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

/** A dash pattern for a stroke of width `w`. */
const dashAttr = (d: Dash, w: number) =>
  d === "dash" ? `stroke-dasharray="${w * 2.4} ${w * 1.8}" stroke-linecap="butt"` : d === "dot" ? `stroke-dasharray="0.1 ${w * 2.1}"` : "";

export const dashSvg = (d: Dash) => svg(56, 14, `<path d="M4 7H52" stroke-width="2.4" ${dashAttr(d, 2.4)}/>`);

/** An arrowhead drawn at (x, 8), pointing left (dir -1) or right (dir 1). */
function headAt(kind: Head, x: number, dir: 1 | -1): string {
  const y = 8;
  const L = 8;
  const b = x - dir * L;
  switch (kind) {
    case "arrow":
      return `<path d="M${x} ${y}L${b} ${y - 5}L${x - dir * L * 0.7} ${y}L${b} ${y + 5}Z" fill="currentColor" stroke="none"/>`;
    case "triangle":
      return `<path d="M${x} ${y}L${b} ${y - 4.6}L${b} ${y + 4.6}Z" fill="currentColor" stroke="none"/>`;
    case "open":
      return `<path d="M${b} ${y - 5}L${x} ${y}L${b} ${y + 5}" stroke-width="2"/>`;
    case "circle":
      return `<circle cx="${x - dir * 3}" cy="${y}" r="3.6" fill="currentColor" stroke="none"/>`;
    case "ring":
      return `<circle cx="${x - dir * 3.4}" cy="${y}" r="3.4" stroke-width="1.6"/>`;
    case "square":
      return `<rect x="${x - dir * 3 - 3.4}" y="${y - 3.4}" width="6.8" height="6.8" fill="currentColor" stroke="none"/>`;
    case "diamond":
      return `<path d="M${x} ${y}L${x - dir * 4.5} ${y - 4}L${x - dir * 9} ${y}L${x - dir * 4.5} ${y + 4}Z" fill="currentColor" stroke="none"/>`;
    case "bar":
      return `<path d="M${x - dir} ${y - 5.5}V${y + 5.5}" stroke-width="2.2"/>`;
  }
  return "";
}

/** The end of a line with a head on it: `side` is which end of the line it shows. */
export function headSvg(kind: Head, side: "start" | "end"): string {
  const end = side === "end";
  const tip = end ? 38 : 4;
  const inset = kind === "none" ? 0 : kind === "bar" ? 1 : kind === "open" ? 1 : 5;
  const line = end ? `M4 8H${tip - inset}` : `M${tip + inset} 8H38`;
  return svg(42, 16, `<path d="${line}" stroke-width="2"/>${headAt(kind, tip, end ? 1 : -1)}`);
}

export const shapeSvg = (kind: string) =>
  svg(
    28,
    20,
    kind === "rect"
      ? `<rect x="3" y="3" width="22" height="14" stroke-width="1.8"/>`
      : kind === "rounded"
        ? `<rect x="3" y="3" width="22" height="14" rx="4.5" stroke-width="1.8"/>`
        : kind === "ellipse"
          ? `<ellipse cx="14" cy="10" rx="11" ry="7" stroke-width="1.8"/>`
          : kind === "polygon"
            ? `<path d="M6 16L3.5 7L13 3L24.5 6.5L21 16Z" stroke-width="1.8"/>`
            : kind === "circle"
              ? `<circle cx="14" cy="10" r="7.5" stroke-width="1.8"/>`
              : kind === "square"
                ? `<rect x="6.5" y="2.5" width="15" height="15" rx="2" stroke-width="1.8"/>`
                : kind === "pin"
                  ? `<path d="M14 18.5s-6.5-5.6-6.5-10a6.5 6.5 0 0 1 13 0c0 4.4-6.5 10-6.5 10z" stroke-width="1.8"/>`
                  : "",
  );

/** Callout bodies, each with a little wedge tail. */
export function calloutSvg(kind: string): string {
  const body =
    kind === "rect"
      ? `M3 3H25V14H12L8 18.5V14H3Z`
      : kind === "rounded"
        ? `M7 3H21A4 4 0 0 1 25 7V10A4 4 0 0 1 21 14H12L8 18.5V14H7A4 4 0 0 1 3 10V7A4 4 0 0 1 7 3Z`
        : kind === "pill"
          ? `M9.5 3H18.5A5.5 5.5 0 0 1 18.5 14H12L8 18.5V13.6A5.5 5.5 0 0 1 9.5 3Z`
          : `M14 2.5C20.1 2.5 25 5.3 25 8.6S20.1 14.7 14 14.7C12.9 14.7 11.8 14.6 10.8 14.4L6.5 18.5L7.4 13.4C4.7 12.3 3 10.6 3 8.6C3 5.3 7.9 2.5 14 2.5Z`;
  return svg(28, 20, `<path d="${body}" stroke-width="1.7"/>`);
}

export const tailSvg = (kind: string) =>
  svg(
    28,
    20,
    `<rect x="${kind === "none" ? 6 : 9}" y="${kind === "none" ? 5.5 : 2.5}" width="16" height="9" rx="3" stroke-width="1.6"/>` +
      (kind === "none"
        ? ""
        : kind === "wedge"
        ? `<path d="M13 11.5L5 18L17 11.5" stroke-width="1.6"/>`
        : kind === "line"
          ? `<path d="M14 11.5L5.5 17.5" stroke-width="1.6"/><path d="M4 18.5L5 14.6L8 17.3Z" fill="currentColor" stroke="none"/>`
          : `<circle cx="10" cy="14.6" r="1.8" stroke-width="1.4"/><circle cx="6" cy="17.6" r="1.1" stroke-width="1.2"/>`),
  );

export const blurSvg = (mode: string) =>
  mode === "noise"
    ? svg(28, 20, `<g fill="currentColor" stroke="none">${Array.from({ length: 40 }, (_, i) => `<rect x="${4 + (i % 8) * 2.5}" y="${4 + Math.floor(i / 8) * 2.5}" width="2.5" height="2.5" opacity="${[0.9, 0.25, 0.6, 0.4, 0.75][(i * i + i * 3) % 5]}"/>`).join("")}</g>`)
    : mode === "pixelate"
    ? svg(28, 20, `<g fill="currentColor" stroke="none"><rect x="3" y="3" width="5.5" height="4.5" opacity=".9"/><rect x="8.5" y="3" width="5.5" height="4.5" opacity=".45"/><rect x="14" y="3" width="5.5" height="4.5" opacity=".75"/><rect x="19.5" y="3" width="5.5" height="4.5" opacity=".3"/><rect x="3" y="7.5" width="5.5" height="4.5" opacity=".4"/><rect x="8.5" y="7.5" width="5.5" height="4.5" opacity=".8"/><rect x="14" y="7.5" width="5.5" height="4.5" opacity=".35"/><rect x="19.5" y="7.5" width="5.5" height="4.5" opacity=".7"/><rect x="3" y="12" width="5.5" height="4.5" opacity=".7"/><rect x="8.5" y="12" width="5.5" height="4.5" opacity=".3"/><rect x="14" y="12" width="5.5" height="4.5" opacity=".9"/><rect x="19.5" y="12" width="5.5" height="4.5" opacity=".5"/></g>`)
    : mode === "blur"
      ? svg(28, 20, `<defs><filter id="bl" x="-20%" y="-30%" width="140%" height="160%"><feGaussianBlur stdDeviation="1.6"/></filter></defs><g filter="url(#bl)" fill="currentColor" stroke="none"><rect x="5" y="5" width="12" height="3" rx="1.5"/><rect x="5" y="11" width="18" height="3" rx="1.5" opacity=".7"/></g>`)
      : svg(28, 20, `<rect x="3" y="3.5" width="22" height="13" rx="2" fill="currentColor" stroke="none"/>`);

/** A spotlight: the shape stays clear, the area around it is dimmed. */
export const spotSvg = (shape: string) =>
  svg(
    28,
    20,
    `<rect x="1.5" y="1.5" width="25" height="17" rx="2" fill="currentColor" opacity=".35" stroke="none"/>` +
      (shape === "ellipse"
        ? `<ellipse cx="14" cy="10" rx="7.5" ry="5" fill="#2a2a2c" stroke="currentColor" stroke-width="1.4"/>`
        : `<rect x="6.5" y="5" width="15" height="10" rx="${shape === "rounded" ? 3 : 0}" fill="#2a2a2c" stroke="currentColor" stroke-width="1.4"/>`),
  );

export const magnifySvg = (shape: string) =>
  svg(
    28,
    20,
    `<circle cx="7" cy="14" r="3" stroke-width="1.2" stroke-dasharray="1.6 1.4"/><path d="M9.5 12.2L14 9" stroke-width="1" opacity=".7"/>` +
      (shape === "square" ? `<rect x="13" y="2" width="13" height="13" rx="1.5" stroke-width="1.8"/>` : `<circle cx="19.5" cy="8.5" r="6.5" stroke-width="1.8"/>`),
  );

/** A highlight drawn as a shape. */
export const hlShapeSvg = (shape: string) =>
  svg(
    28,
    20,
    shape === "ellipse"
      ? `<ellipse cx="14" cy="10" rx="11" ry="6" fill="currentColor" opacity=".75" stroke="none"/>`
      : `<rect x="3" y="5" width="22" height="10" rx="${shape === "rounded" ? 4 : 0.5}" fill="currentColor" opacity=".75" stroke="none"/>`,
  );

export const highlightSvg = (draw: string) =>
  draw === "pen"
    ? svg(28, 20, `<path d="M4 13c4-6 7-6 9-2s5 4 11-3" stroke-width="5" opacity=".75"/>`)
    : draw === "line"
      ? svg(28, 20, `<path d="M5 15L23 5" stroke-width="5" stroke-linecap="round" opacity=".75"/>`)
      : svg(28, 20, `<rect x="3" y="6" width="22" height="8" rx="1" fill="currentColor" opacity=".75" stroke="none"/>`);

export const seqSvg = (seq: string) => {
  const t = seq === "123" ? ["1", "2", "3"] : seq === "ABC" ? ["A", "B", "C"] : ["a", "b", "c"];
  return svg(
    40,
    16,
    t.map((c, i) => `<circle cx="${7 + i * 13}" cy="8" r="6" fill="currentColor" stroke="none" opacity=".9"/><text x="${7 + i * 13}" y="11" text-anchor="middle" font-size="8.5" font-weight="700" fill="#1c1c1e" stroke="none" font-family="-apple-system, sans-serif">${c}</text>`).join(""),
  );
};

/** The colour palette in the colour dropdowns: brights, then greys, then soft tints. */
export const PALETTE = [
  "#FF3B30", "#FF9F0A", "#FFD60A", "#30D158", "#64D2FF", "#0A84FF", "#5E5CE6", "#BF5AF2",
  "#FF375F", "#A2845E", "#00C7BE", "#007A33", "#003A8C", "#7A1F1F", "#B35900", "#6B3FA0",
  "#FFFFFF", "#E5E5EA", "#C7C7CC", "#8E8E93", "#636366", "#3A3A3C", "#1C1C1E", "#000000",
  "#FFD1CF", "#FFE5C2", "#FFF5BF", "#CDF5D8", "#D3F1FF", "#CFE5FF", "#DCDBFA", "#F0D9FB",
];
