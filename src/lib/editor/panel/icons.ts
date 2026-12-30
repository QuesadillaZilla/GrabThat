// Little pictures for the Properties panel's dropdowns: line styles, arrowheads and shapes.
// Drawn in currentColor so they follow the panel's text colour.

import type { Dash, Head } from "../doc";

export type Choice = { id: string; label: string; svg: string; /** Shorter, for under its picture. */ name?: string };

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

/** A line with a label: the box around it, or none. */
export const labelSvg = (label: string) =>
  svg(
    42,
    16,
    label === "none"
      ? `<path d="M4 8H38" stroke-width="2"/>`
      : `<path d="M3 8H${label === "words" ? 11 : 10}M${label === "words" ? 31 : 32} 8H39" stroke-width="2"/>${label === "words" ? "" : `<rect x="11" y="1.5" width="20" height="13" rx="${label === "pill" ? 6.5 : label === "square" ? 0.5 : 3.5}" stroke-width="1.8"/>`}<path d="M18 11.2L21 4.8L24 11.2M19.1 9.2H22.9" stroke-width="1.4"/>`,
  );

export const blurSvg = (mode: string) =>
  mode === "noise"
    ? svg(28, 20, `<g fill="currentColor" stroke="none">${Array.from({ length: 40 }, (_, i) => `<rect x="${4 + (i % 8) * 2.5}" y="${4 + Math.floor(i / 8) * 2.5}" width="2.5" height="2.5" opacity="${[0.9, 0.25, 0.6, 0.4, 0.75][(i * i + i * 3) % 5]}"/>`).join("")}</g>`)
    : mode === "pixelate"
    ? svg(28, 20, `<g fill="currentColor" stroke="none"><rect x="3" y="3" width="5.5" height="4.5" opacity=".9"/><rect x="8.5" y="3" width="5.5" height="4.5" opacity=".45"/><rect x="14" y="3" width="5.5" height="4.5" opacity=".75"/><rect x="19.5" y="3" width="5.5" height="4.5" opacity=".3"/><rect x="3" y="7.5" width="5.5" height="4.5" opacity=".4"/><rect x="8.5" y="7.5" width="5.5" height="4.5" opacity=".8"/><rect x="14" y="7.5" width="5.5" height="4.5" opacity=".35"/><rect x="19.5" y="7.5" width="5.5" height="4.5" opacity=".7"/><rect x="3" y="12" width="5.5" height="4.5" opacity=".7"/><rect x="8.5" y="12" width="5.5" height="4.5" opacity=".3"/><rect x="14" y="12" width="5.5" height="4.5" opacity=".9"/><rect x="19.5" y="12" width="5.5" height="4.5" opacity=".5"/></g>`)
    : mode === "blur"
      ? svg(28, 20, `<defs><filter id="bl" x="-20%" y="-30%" width="140%" height="160%"><feGaussianBlur stdDeviation="1.6"/></filter></defs><g filter="url(#bl)" fill="currentColor" stroke="none"><rect x="5" y="5" width="12" height="3" rx="1.5"/><rect x="5" y="11" width="18" height="3" rx="1.5" opacity=".7"/></g>`)
      : svg(28, 20, `<rect x="3" y="3.5" width="22" height="13" rx="2" fill="currentColor" stroke="none"/>`);

export const highlightSvg = (draw: string) =>
  draw === "pen"
    ? svg(28, 20, `<path d="M4 13c4-6 7-6 9-2s5 4 11-3" stroke-width="5" opacity=".75"/>`)
    : draw === "line"
      ? svg(28, 20, `<path d="M5 15L23 5" stroke-width="5" stroke-linecap="round" opacity=".75"/>`)
      : svg(28, 20, `<rect x="3" y="6" width="22" height="8" rx="1" fill="currentColor" opacity=".75" stroke="none"/>`);

// ---- Larger pictures: an outlined shape with a soft fill, and its tail solid -------------------

const LOW = [7, 2, 34, 17] as const; // room for a tail under it
/** For the shapes that reach a little past their box. */
const LOWER = [8, 3.6, 32, 14.8] as const;
const MID = [7, 7.5, 34, 19] as const;

function softBody(kind: string, [x, y, w, h]: readonly [number, number, number, number]): string {
  if (kind === "oval") return `<ellipse cx="${x + w / 2}" cy="${y + h / 2}" rx="${w / 2}" ry="${h / 2}"/>`;
  const at = (pts: number[][]) => `<path d="M${pts.map(([u, v]) => `${(x + u * w).toFixed(1)} ${(y + v * h).toFixed(1)}`).join("L")}z"/>`;
  // Drawn 33.5 by 19.8, then made to fit.
  if (kind === "cloud") {
    const k = Math.min(w / 33.5, h / 19.8);
    const [cx, cy] = [x + w / 2, y + h / 2];
    return `<path vector-effect="non-scaling-stroke" transform="translate(${cx} ${cy}) scale(${k.toFixed(3)}) translate(-17.25 -9.3)" d="M5.5 19a5.2 5.2 0 0 1-2.5-9.6a6 6 0 0 1 7.5-6.4a7.5 7.5 0 0 1 12.5-.5a5.6 5.6 0 0 1 7.5 6.5a5 5 0 0 1-3 10z"/>`;
  }
  if (kind === "burst") return at(Array.from({ length: 22 }, (_, i) => [0.5 + Math.sin((i * Math.PI) / 11) * (i % 2 ? 0.38 : 0.52), 0.5 - Math.cos((i * Math.PI) / 11) * (i % 2 ? 0.38 : 0.56)]));
  if (kind === "sign") return at([[0, 0.17], [0.68, 0.17], [0.68, -0.08], [1.02, 0.5], [0.68, 1.08], [0.68, 0.83], [0, 0.83]]);
  if (kind === "folded") return at([[0.06, 0], [0.94, 0], [0.94, 0.66], [0.76, 1], [0.06, 1]]) + at([[0.94, 0.66], [0.76, 0.66], [0.76, 1]]);
  return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${kind === "rect" ? 1 : kind === "pill" ? h / 2 : 5}"/>`;
}

const TAIL: Record<string, string> = {
  wedge: `<path d="M14.5 12L8 32L33 12z"/>`,
  line: `<path d="M25.5 13.5L14 26" fill="none" stroke="currentColor" stroke-width="3"/><path d="M8.5 31.7L11.3 21.3L19 28.7z"/>`,
  bubbles: `<circle cx="17.5" cy="25.2" r="3.5"/><circle cx="9.8" cy="30.3" r="2.2"/>`,
};

/** A callout's body, with a tail if it has one. The outline and the tail stay outside the body. */
export function softSvg(shape: string, tail = "none"): string {
  const body = softBody(shape, tail === "none" ? MID : ["cloud", "burst", "sign"].includes(shape) ? LOWER : LOW);
  const id = `soft-${shape}-${tail}`;
  return `<svg viewBox="0 0 48 34" width="48" height="34" aria-hidden="true"><mask id="${id}" maskUnits="userSpaceOnUse" x="-4" y="-4" width="56" height="42"><rect x="-4" y="-4" width="56" height="42" fill="#fff"/><g fill="#000">${body}</g></mask><g fill="currentColor" opacity=".16">${body}</g><g mask="url(#${id})"><g fill="none" stroke="currentColor" stroke-width="3.2" stroke-linejoin="round">${body}</g><g fill="currentColor">${TAIL[tail] ?? ""}</g></g></svg>`;
}

// ---- Pictures for the tiles and the rows with names: outlines with a soft fill, as the callouts' ---

const SHAPE: Record<string, string> = {
  rect: `<rect x="7" y="7.5" width="34" height="19" rx="1"/>`,
  rounded: `<rect x="7" y="7.5" width="34" height="19" rx="5"/>`,
  ellipse: `<ellipse cx="24" cy="17" rx="17" ry="9.5"/>`,
  polygon: `<path d="M11 26L7.5 12.5L23 7.5L41 12.5L35 26z"/>`,
  circle: `<circle cx="24" cy="17" r="11"/>`,
  square: `<rect x="13.5" y="6.5" width="21" height="21" rx="3"/>`,
  pin: `<path d="M24 31s-9.5-8.3-9.5-15a9.5 9.5 0 0 1 19 0c0 6.7-9.5 15-9.5 15z"/>`,
  free: `<path d="M10 11c6-5 14 0 20-3s13 3 9 9-1 10-9 10-9 3-15 0-11-10-5-16z"/>`,
};
const big = (body: string) => svg(48, 34, body);

export const softShape = (kind: string) => big(`<g fill="currentColor" fill-opacity=".16" stroke-width="1.7">${SHAPE[kind]}</g>`);
export const solidShape = (kind: string) => big(`<g fill="currentColor" fill-opacity=".5" stroke="none">${SHAPE[kind]}</g>`);
export const marquee = (kind: string) => big(`<g stroke-width="1.8" stroke-dasharray="3.4 2.8">${SHAPE[kind]}</g>`);
export const selectSvg = (kind: string) =>
  kind === "wand"
    ? big(`<g stroke-width="2.2"><path d="M13 28L27 14"/><path d="M31 10h.01" stroke-width="2.6"/><path d="M31 3v2.6M31 14.4V17M24 10h2.6M35.4 10H38M18 5v4M16 7h4M37 20v4M35 22h4" stroke-width="1.7"/></g>`)
    : marquee(kind);
/** Small, for beside a word: a new selection, one with more to it, and one with a corner taken out. */
export const modeSvg = (mode: string) =>
  svg(
    16,
    16,
    mode === "new"
      ? `<rect x="2.5" y="2.5" width="11" height="11" rx="2" stroke-width="1.4" stroke-dasharray="2.6 1.9"/>`
      : mode === "add"
        ? `<path d="M3.5 2h5A1.5 1.5 0 0 1 10 3.5V6h2.5A1.5 1.5 0 0 1 14 7.5v5a1.5 1.5 0 0 1-1.5 1.5h-5A1.5 1.5 0 0 1 6 12.5V10H3.5A1.5 1.5 0 0 1 2 8.5v-5A1.5 1.5 0 0 1 3.5 2z" stroke-width="1.4" fill="currentColor" fill-opacity=".22"/>`
        : `<path d="M3.5 2h5A1.5 1.5 0 0 1 10 3.5V6H7.5A1.5 1.5 0 0 0 6 7.5V10H3.5A1.5 1.5 0 0 1 2 8.5v-5A1.5 1.5 0 0 1 3.5 2z" stroke-width="1.4" fill="currentColor" fill-opacity=".22"/><path d="M10 6h2.5A1.5 1.5 0 0 1 14 7.5v5a1.5 1.5 0 0 1-1.5 1.5h-5A1.5 1.5 0 0 1 6 12.5V10" stroke-width="1.2" stroke-dasharray="2 1.7"/>`,
  );
/** Patches of one color: only the ones that hang together, or the ones apart from them too. */
export const whereSvg = (where: string) => {
  const on = `fill="currentColor" fill-opacity=".45"`;
  const far = where === "all" ? on : `opacity=".5" stroke-dasharray="2.6 2.2"`;
  return big(`<g stroke-width="1.7"><path d="M8 6h13v9h7v13H8z" ${on}/><rect x="33" y="6" width="8" height="8" rx="2" ${far}/><rect x="33" y="20" width="8" height="8" rx="2" ${far}/></g>`);
};
/** The shape stays clear in a dimmed picture. */
export const spotShape = (kind: string) =>
  big(
    `<mask id="spot-${kind}" maskUnits="userSpaceOnUse" x="0" y="0" width="48" height="34"><rect width="48" height="34" fill="#fff" stroke="none"/><g fill="#000" stroke="none" transform="translate(6 4.25) scale(.75)">${SHAPE[kind]}</g></mask><rect x="2" y="2" width="44" height="30" rx="4" fill="currentColor" fill-opacity=".5" stroke="none" mask="url(#spot-${kind})"/><g stroke-width="1.9" transform="translate(6 4.25) scale(.75)">${SHAPE[kind]}</g>`,
  );
export const lens = (kind: string) =>
  big(
    `<circle cx="11" cy="24" r="5" stroke-width="1.5" stroke-dasharray="2.2 2"/><path d="M15 21L20 18" stroke-width="1.3" opacity=".7"/><g fill="currentColor" fill-opacity=".16" stroke-width="1.7">${kind === "square" ? `<rect x="20" y="4" width="21" height="21" rx="3"/>` : `<circle cx="30.5" cy="14.5" r="10.5"/>`}</g>`,
  );
/** What Cut Out takes away, and the edge it leaves. */
export const cutSvg = (axis: string) =>
  big(
    axis === "y"
      ? `<path d="M7 7h34M7 27h34" stroke-width="1.8"/><rect x="7" y="12.5" width="34" height="9" fill="currentColor" fill-opacity=".3" stroke-width="1.5" stroke-dasharray="3 2.5"/>`
      : `<path d="M7 6v22M41 6v22" stroke-width="1.8"/><rect x="18" y="6" width="12" height="22" fill="currentColor" fill-opacity=".3" stroke-width="1.5" stroke-dasharray="3 2.5"/>`,
  );
export const waySvg = (way: string) =>
  big(`<g stroke-width="1.8"><path d="M8 4h32M8 30h32"/>${way === "cut" ? `<rect x="8" y="11" width="32" height="12" rx="2" stroke-dasharray="3.4 2.8" fill="currentColor" fill-opacity=".12"/><path d="M20 17h8"/>` : `<rect x="8" y="9" width="32" height="16" rx="2" stroke-dasharray="3.4 2.8" fill="currentColor" fill-opacity=".12"/><path d="M19.5 17h9M24 12.5v9"/>`}</g>`);
/** Lines running from one side to the other, or a solid strip between them. */
export const spaceSvg = (kind: string, axis: string) =>
  big(
    `<g stroke-width="1.8">${
      axis === "y"
        ? `<path d="M8 4h32M8 30h32${kind === "stretch" ? "M12 9v16M18 9v16M24 9v16M30 9v16M36 9v16" : ""}"/>${kind === "stretch" ? "" : `<rect x="8" y="10" width="32" height="14" rx="2" fill="currentColor" fill-opacity=".5" stroke="none"/>`}`
        : `<path d="M8 5v24M40 5v24${kind === "stretch" ? "M14 8h20M14 14h20M14 20h20M14 26h20" : ""}"/>${kind === "stretch" ? "" : `<rect x="15" y="5" width="18" height="24" rx="2" fill="currentColor" fill-opacity=".5" stroke="none"/>`}`
    }</g>`,
  );
export const seamSvg = (seam: string) =>
  big(`<path d="${seam === "wave" ? "M6 17q9-13 18 0t18 0" : seam === "zigzag" ? "M6 21l4.5-8 4.5 8 4.5-8 4.5 8 4.5-8 4.5 8 4.5-8 4.5 8" : seam === "torn" ? "M6 18l3-5 4 3 3 5 5-7 3 4 4-2 3 5 4-8 3 4 4-1" : "M6 17h36"}" stroke-width="2.2"/>`);
/** The nine directions of a shadow, the one in use marked (0 for none). */
export const shadowSvg = (dir: number) =>
  svg(
    30,
    30,
    Array.from({ length: 9 }, (_, i) => {
      const [x, y, on] = [5 + (i % 3) * 10, 5 + Math.floor(i / 3) * 10, dir === i + 1];
      return `${on ? `<rect x="${x - 4.5}" y="${y - 4.5}" width="9" height="9" rx="2.5" fill="var(--chosen)" stroke="none"/>` : ""}<circle cx="${x}" cy="${y}" r="${on ? 1.6 : 1.2}" fill="currentColor" stroke="none" opacity="${on ? 1 : 0.6}"/>`;
    }).join(""),
  );

/** The kinds of edge a picture can have. The picture is above the line. */
export const edgeSvg = (kind: string) =>
  kind === "fade"
    ? big(`<defs><linearGradient id="edge-fade" x1="0" y1="0" x2="0" y2="1"><stop offset=".15" stop-color="currentColor" stop-opacity=".6"/><stop offset="1" stop-color="currentColor" stop-opacity="0"/></linearGradient></defs><rect x="8" y="6" width="32" height="22" rx="1" fill="url(#edge-fade)" stroke="none"/>`)
    : big(
        `<path d="${{ rounded: "M8 7h32v12a7 7 0 0 1-7 7H15a7 7 0 0 1-7-7z", torn: "M8 7h32v15l-4-2-3 6-4-4-4 3-3-5-5 5-4-3-5 4z", wave: "M8 7h32v14q-8 11-16 0t-16 0z", zigzag: "M8 7h32v13l-3.2 7-3.2-7-3.2 7-3.2-7-3.2 7-3.2-7-3.2 7-3.2-7-3.2 7-3.2-7z" }[kind]}" fill="currentColor" fill-opacity=".16" stroke-width="1.7"/>`,
      );
export const pointSvg = (way: string) => big(`<g transform="rotate(${{ r: 0, d: 90, l: 180, u: 270 }[way]} 24 17)"><path d="M13 17H34M27 10l7 7-7 7" stroke-width="2.2"/></g>`);
