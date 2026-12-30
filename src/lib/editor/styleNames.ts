// A plain name for a style as it's saved, such as "Red dashed arrow" (PRD ED-18).
import type { Look, StyledTool } from "./styles";

export const NAME_MAX = 40;

/** The everyday name of a color, or "" if there isn't one. */
export function colorName(color: unknown): string {
  const hex = typeof color === "string" ? /^#([0-9a-f]{6})/i.exec(color)?.[1] : undefined;
  if (!hex) return "";
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  const light = max - d / 2;
  if (light > 0.96) return "White";
  if (max < 0.16) return "Black";
  if (d < 0.07) return "Gray";
  const hue = 60 * (max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4);
  if (hue >= 15 && hue < 45 && (max < 0.75 || d / max < 0.45) && light < 0.75) return "Brown";
  if (hue < 14 || hue >= 350) return light > 0.8 ? "Pink" : "Red";
  if (hue < 43) return "Orange";
  if (hue < 66) return "Yellow";
  if (hue < 165) return "Green";
  if (hue < 192) return "Teal";
  if (hue < 238) return "Blue";
  if (hue < 295) return "Purple";
  return "Pink";
}

const SHAPES: Record<string, string> = { rect: "box", rounded: "box", ellipse: "oval", polygon: "polygon", circle: "circle", square: "square" };
const BLURS: Record<string, string> = { noise: "Scramble", pixelate: "Pixelate", blur: "Blur", solid: "Solid cover" };

export function styleName(t: StyledTool, look: Look): string {
  const color = colorName(t === "callout" ? look.fill : t === "text" && look.bg ? look.bg : look.color);
  const dash = look.dash === "dash" ? "dashed" : look.dash === "dot" ? "dotted" : "";
  const shape = SHAPES[String(look.shape)] ?? "";
  const say = (...words: string[]) => {
    const s = words.filter(Boolean).join(" ");
    return s[0].toUpperCase() + s.slice(1);
  };
  switch (t) {
    case "arrow":
    case "line":
      if (look.label !== "none" && typeof look.text === "string" && look.text.trim()) return look.text.trim().slice(0, NAME_MAX);
      return say(color, dash, t);
    case "stack":
      return "Stack arrow";
    case "text":
    case "step":
      return say(color, dash, t);
    case "pen":
      return say(color, dash, "pen");
    case "shape":
      return say(color, dash, look.fill ? "filled" : "", shape);
    case "callout":
      return say(color, look.shape === "oval" ? "oval" : ({ pill: "pill", cloud: "cloud", burst: "burst", sign: "signpost", folded: "folded" } as Record<string, string>)[String(look.shape)] ?? "", "callout");
    case "highlighter":
      return say(color, look.draw === "line" ? "line" : look.draw === "shape" ? shape : "", "highlight");
    case "blur":
      return say(BLURS[String(look.mode)] ?? "Blur", shape === "box" ? "" : shape);
    case "spotlight":
      return say(shape === "box" ? "" : shape, "spotlight");
    case "magnify":
      return say(color, "magnifier");
    case "stamp":
      return "Stamp";
    case "area":
      return "Selection";
    case "fill":
      return say(color, "fill");
  }
}

/** `name`, numbered if it's taken. */
export function freeName(name: string, taken: string[]): string {
  if (!taken.includes(name)) return name;
  for (let n = 2; ; n++) if (!taken.includes(`${name} ${n}`)) return `${name} ${n}`;
}
