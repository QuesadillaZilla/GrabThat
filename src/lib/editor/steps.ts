// What each step says. Steps that look the same count together, and each look has its own count: red
// circles go 1 2 3 while blue letters go A B C. Only numbers here; render.ts draws.
import { inkOn, type Ann, type Patch, type StepAnn } from "./doc";

type StepLook = Pick<StepAnn, "color" | "textColor" | "shape" | "seq">;

/** The same for steps that count together. Size, shadow and opacity don't matter. */
const lookOf = (s: StepLook) => [s.shape, s.seq, s.color, s.textColor ?? inkOn(s.color)].join().toLowerCase() + (s.seq === "ABC" ? "+" : "");

/** Steps that were flattened keep their numbers, and the count goes on after them. */
function count(anns: Ann[], patches: Pick<Patch, "items">[]) {
  const last = new Map<string, number>();
  const by = new Map<string, number>();
  for (const a of patches.flatMap((p) => p.items ?? [])) if (a.type === "step" && a.is) last.set(lookOf(a), Math.max(last.get(lookOf(a)) ?? 0, a.is));
  for (const a of anns) {
    if (a.type !== "step") continue;
    const look = lookOf(a);
    const before = last.get(look) ?? 0;
    const n = a.restart ? 1 : (a.is ?? before + 1);
    last.set(look, a.restart ? 1 : Math.max(before, n));
    by.set(a.id, n);
  }
  return { last, by };
}

/** The place of every step in its look's count, by id. */
export const stepCounts = (anns: Ann[], patches: Pick<Patch, "items">[] = []): Map<string, number> => count(anns, patches).by;
/** The place the next step gets, with this look. */
export const nextStep = (anns: Ann[], look: StepLook, patches: Pick<Patch, "items">[] = []): number => (count(anns, patches).last.get(lookOf(look)) ?? 0) + 1;

/** Lets go of numbers that were held, once the steps say the same without. */
export function loosen(anns: Ann[], patches: Pick<Patch, "items">[]) {
  for (const a of anns) {
    if (a.type !== "step" || !a.is) continue;
    const now = JSON.stringify([...stepCounts(anns, patches)]);
    const { is } = a;
    delete a.is;
    if (JSON.stringify([...stepCounts(anns, patches)]) !== now) a.is = is;
  }
}
