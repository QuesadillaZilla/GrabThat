// Smart redact (PRD ED-17). Text recognition finds emails, phone and card numbers, IP addresses
// and keys; each match is outlined on the canvas and listed in the Blur panel, and one click
// blurs the ticked ones.

import { invoke } from "@tauri-apps/api/core";
import { insertAnn, newId, overlaps, type Ann, type BlurAnn, type Rect } from "./doc";
import { mapThroughCuts, type Cut } from "./cutout";
import { covered, isShaped } from "./region";
import { eachStep, stepsTo, turnRect } from "./turn";
import type { Ed } from "./ed.svelte";

export type Found = { kind: "key" | "card" | "email" | "ip" | "phone"; text: string; x: number; y: number; w: number; h: number };

export const KIND_LABEL: Record<Found["kind"], string> = { key: "Key", card: "Card", email: "Email", ip: "IP", phone: "Phone" };

/** The blur box for a match: a little larger than the text, so no edge pixels show. On a turned
    picture the text stands on its side, so its height is the shorter way. */
export function redactBox(f: Rect): Rect {
  const pad = Math.max(2, Math.min(f.w, f.h) * 0.18);
  return { x: Math.round(f.x - pad), y: Math.round(f.y - pad), w: Math.round(f.w + pad * 2), h: Math.round(f.h + pad * 2) };
}

/** True if an existing blur already hides most of this box. */
export function alreadyBlurred(anns: Ann[], b: Rect): boolean {
  return anns.some((a) => {
    if (a.type !== "blur") return false;
    if (isShaped(a)) return covered(a, b) > 0.95;
    const ix = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x));
    const iy = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
    return ix * iy >= 0.8 * b.w * b.h;
  });
}

/** Text is read from the original capture: this moves a box there through any turn and cuts, to
 *  where it is on the page. Null if it was cut out. */
export function onPage({ st }: Ed): (r: Rect) => Rect | null {
  const cuts = $state.snapshot(st.doc.cuts) as Cut[];
  const steps = stepsTo(st.doc.turn);
  const size = { w: st.info!.width, h: st.info!.height };
  return ({ x, y, w, h }) => {
    let b: Rect = { x, y, w, h };
    eachStep(steps, size, (op, s) => (b = turnRect(op, s, b)));
    return mapThroughCuts(cuts, b);
  };
}

export async function scanRedact(ed: Ed) {
  const { st } = ed;
  if (!st.info || st.redact.busy) return;
  const id = st.info.id;
  if (st.tool !== "blur") ed.pickTool("blur");
  st.redact = { busy: true, items: null, error: null };
  try {
    const raw = await invoke<Found[]>("editor_redact_scan");
    // Another capture was opened mid-scan: these boxes belong to the old one (and `load`
    // has already reset the panel).
    if (st.info?.id !== id) return;
    const place = onPage(ed);
    const found = raw.flatMap((f) => {
      const r = place(f);
      return r && r.w > 1 && r.h > 1 ? [{ ...f, ...r }] : [];
    });
    const items = found.map((f) => {
      const covered = alreadyBlurred(st.doc.anns, redactBox(f));
      return { ...f, on: !covered, covered };
    });
    st.redact = { busy: false, items, error: null };
  } catch (e) {
    if (st.info?.id !== id) return;
    st.redact = { busy: false, items: null, error: String(e) };
  }
  ed.scene.renderUi();
}

export function applyRedact(ed: Ed) {
  const { st } = ed;
  const picked = (st.redact.items ?? []).filter((i) => i.on);
  if (!picked.length) return;
  const anns: BlurAnn[] = picked.map((f) => ({ id: newId(), type: "blur", ...redactBox(f), ...st.styles.blur, shape: "rect", mode: "noise" }));
  ed.s.commit((d) => {
    for (const a of anns) {
      // The text may since have been lifted and moved: cover it in the piece as well.
      for (const p of d.anns) if (p.type === "piece" && overlaps(p.src, a)) p.redact = [...(p.redact ?? []), { ...a }];
      insertAnn(d.anns, a);
    }
  });
  st.flash(`Hid ${anns.length} ${anns.length === 1 ? "item" : "items"}`);
  clearRedact(ed);
}

export function clearRedact(ed: Ed) {
  ed.st.redact = { busy: false, items: null, error: null };
  ed.scene.renderUi();
}
