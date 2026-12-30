// What each step says. Steps that look the same count together, and each look has its own count: red
// circles go 1 2 3 while blue letters go A B C. Only numbers here; render.ts draws.
import { inkOn, type Ann, type StepAnn } from "./doc";

type StepLook = Pick<StepAnn, "color" | "textColor" | "shape" | "seq">;

/** The same for steps that count together. Size, shadow and opacity don't matter. */
const lookOf = (s: StepLook) => [s.shape, s.seq, s.color, s.textColor ?? inkOn(s.color)].join().toLowerCase() + (s.seq === "ABC" ? "+" : "");

function count(anns: Ann[]) {
  const last = new Map<string, number>();
  const by = new Map<string, number>();
  for (const a of anns) {
    if (a.type !== "step") continue;
    const look = lookOf(a);
    const n = a.restart ? 1 : (last.get(look) ?? 0) + 1;
    last.set(look, n);
    by.set(a.id, n);
  }
  return { last, by };
}

/** The place of every step in its look's count, by id. */
export const stepCounts = (anns: Ann[]): Map<string, number> => count(anns).by;
/** The place the next step gets, with this look. */
export const nextStep = (anns: Ann[], look: StepLook): number => (count(anns).last.get(lookOf(look)) ?? 0) + 1;
