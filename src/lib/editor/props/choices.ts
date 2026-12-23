// The pictures in the properties panel's dropdowns.

import { FONTS, HEADS } from "../doc";
import { blurSvg, calloutSvg, dashSvg, headSvg, highlightSvg, hlShapeSvg, magnifySvg, seqSvg, shapeSvg, spotSvg, tailSvg, type Choice } from "../panel/icons";

const pics = (list: [string, string][], draw: (id: string) => string): Choice[] => list.map(([id, label]) => ({ id, label, svg: draw(id) }));

export const DASHES: Choice[] = [
  { id: "solid", label: "Solid", svg: dashSvg("solid") },
  { id: "dash", label: "Dashed", svg: dashSvg("dash") },
  { id: "dot", label: "Dotted", svg: dashSvg("dot") },
];
export const STARTS: Choice[] = HEADS.map((h) => ({ id: h.id, label: h.label, svg: headSvg(h.id, "start") }));
export const ENDS: Choice[] = HEADS.map((h) => ({ id: h.id, label: h.label, svg: headSvg(h.id, "end") }));
export const SHAPES = pics([["rect", "Rectangle"], ["rounded", "Rounded rectangle"], ["ellipse", "Ellipse"], ["polygon", "Polygon"]], shapeSvg);
export const CALLOUTS = pics([["rounded", "Rounded"], ["rect", "Square"], ["oval", "Oval"], ["pill", "Pill"]], calloutSvg);
export const TAILS = pics([["none", "No tail"], ["wedge", "Wedge"], ["line", "Arrow"], ["bubbles", "Thought bubbles"]], tailSvg);
export const STEP_SHAPES = pics([["circle", "Circle"], ["square", "Square"], ["pin", "Pin"]], shapeSvg);
export const SEQS = pics([["123", "1, 2, 3"], ["ABC", "A, B, C"], ["abc", "a, b, c"]], seqSvg);
export const BLURS = pics([["pixelate", "Pixelate"], ["blur", "Blur"], ["noise", "Scramble"], ["solid", "Solid color"]], blurSvg);
export const SPOTS = pics([["rect", "Rectangle"], ["rounded", "Rounded"], ["ellipse", "Ellipse"]], spotSvg);
export const MAGS = pics([["circle", "Circle"], ["square", "Square"]], magnifySvg);
export const MARKS = pics([["pen", "Pen"], ["line", "Line"], ["shape", "Shape"]], highlightSvg);
export const HL_SHAPES = pics([["rect", "Rectangle"], ["rounded", "Rounded"], ["ellipse", "Ellipse"]], hlShapeSvg);

const marquee = (d: string) =>
  `<svg width="30" height="22" viewBox="0 0 30 22" fill="none" stroke="currentColor" stroke-width="1.6" stroke-dasharray="3 2.2" stroke-linecap="round"><path d="${d}"/></svg>`;
export const AREA_SHAPES: Choice[] = [
  { id: "rect", label: "Rectangle", svg: marquee("M4 4h22v14H4z") },
  { id: "ellipse", label: "Ellipse", svg: marquee("M15 4c6.1 0 11 3.1 11 7s-4.9 7-11 7S4 14.9 4 11s4.9-7 11-7z") },
  { id: "free", label: "Freehand", svg: marquee("M6 6c4-3 9 0 13-2s8 2 6 6-1 7-6 7-6 2-10 0-7-7-3-11z") },
];
export const AREA_FILLS: Choice[] = [
  { id: "clear", label: "Transparent", svg: `<svg width="34" height="24" viewBox="0 0 34 24"><rect x="2" y="3" width="30" height="18" rx="3" fill="#8E8E93"/><g fill="#fff"><rect x="10" y="8" width="14" height="8"/></g><g fill="#C7C7CC"><rect x="10" y="8" width="3.5" height="4"/><rect x="17" y="8" width="3.5" height="4"/><rect x="13.5" y="12" width="3.5" height="4"/><rect x="20.5" y="12" width="3.5" height="4"/></g></svg>` },
  { id: "auto", label: "Auto-fill (match surroundings)", svg: `<svg width="34" height="24" viewBox="0 0 34 24"><defs><linearGradient id="af" x1="0" x2="1"><stop offset="0" stop-color="#5E5CE6"/><stop offset="1" stop-color="#64D2FF"/></linearGradient></defs><rect x="2" y="3" width="30" height="18" rx="3" fill="url(#af)"/><rect x="10" y="8" width="14" height="8" fill="none" stroke="#fff" stroke-width="1.2" stroke-dasharray="2 1.6"/></svg>` },
  { id: "color", label: "Color", svg: `<svg width="34" height="24" viewBox="0 0 34 24"><rect x="2" y="3" width="30" height="18" rx="3" fill="#8E8E93"/><rect x="10" y="8" width="14" height="8" fill="#FFD60A"/></svg>` },
];
export const FONT_CHOICES: Choice[] = FONTS.map((f) => ({
  id: f.id,
  label: f.label,
  svg: `<span style="font: 15px ${f.css.replace(/"/g, "'")}; line-height: 1; white-space: nowrap">${f.label}</span>`,
}));
