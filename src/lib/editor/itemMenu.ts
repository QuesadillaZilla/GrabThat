// The menus for right-clicking the picture: on an item, everything you do to it that isn't a
// setting; elsewhere, pasting.
import { Menu, PredefinedMenuItem, type IconMenuItemOptions } from "@tauri-apps/api/menu";
import type { Ann, LineAnn } from "./doc";
import { kindOf } from "./several";
import { inStack } from "./stack";
import { joins } from "./stackJoin";
import { hasAngle } from "./turn";
import type { Ed } from "./ed.svelte";
import type { Flat } from "./flat.svelte";

/** Drawn like the panel's own icons, in a box of 24 by 24. */
const ICONS = {
  copy: "M9 9h11v11H9zM5 15H4V4h11v1",
  paste: "M8 5H6v16h12V5h-2M9 3h6v4H9zM12 11v6M9.5 14.5L12 17l2.5-2.5",
  duplicate: "M8 8h12v12H8zM4 16V4h12M14 11v6M11 14h6",
  forward: "M12 20V9M7.5 13L12 8.5l4.5 4.5M4 4h16",
  backward: "M12 4v11M7.5 11l4.5 4.5 4.5-4.5M4 20h16",
  group: "M3 7V3h4M17 3h4v4M21 17v4h-4M7 21H3v-4M7 7h6v6H7zM16.5 11v5.5H11",
  ungroup: "M4 4h7v7H4zM13 13h7v7h-7zM16 4h4v4M8 20H4v-4",
  lock: "M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3",
  unlock: "M6 11h12v9H6zM8.5 11V7.5a3.5 3.5 0 0 1 6.8-1.2",
  straighten: "M4 19L20 5M4 9c0-3 2-5 5-5",
  fit: "M3 5v14M21 5v14M7 12h10M9.5 9.5L7 12l2.5 2.5M14.5 9.5L17 12l-2.5 2.5",
  restart: "M20 12a8 8 0 1 1-2.5-5.8M20 3v4.5h-4.5",
  level: "M3 12h4M17 12h4M12 8a4 4 0 1 0 .01 0zM12 3v2M12 19v2",
  kind: "M4 7V4h3M10 4h4M17 4h3v3M20 10v4M20 17v3h-3M14 20h-4M7 20H4v-3M4 14v-4M9 12.5l2 2 4-4.5",
  join: "M4 5v6M4 8h15M16 5l3 3-3 3M14 17h7M17.5 13.5v7",
  earlier: "M4 5v14M20 12H8.5M13 7.5L8.5 12l4.5 4.5",
  later: "M20 5v14M4 12h11.5M11 7.5l4.5 4.5-4.5 4.5",
  leave: "M4 5v6M4 8h15M16 5l3 3-3 3M14 17h7",
  dash: "M12 3v3M12 8.5v3M12 14v3M12 19.5v2M4 8h4M16 16h4",
  flatten: "M12 3v8M8.5 7.5L12 11l3.5-3.5M5 14.5l7 3 7-3M5 18.5l7 3 7-3",
  unflatten: "M12 11V3M8.5 6.5L12 3l3.5 3.5M5 14.5l7 3 7-3M5 18.5l7 3 7-3",
  delete: "M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3",
};
/** A drawing as the menu takes it: a PNG, 36 pixels for its 18 points. Menus can't recolor one, so
 *  it's gray as the words are in light or dark. */
const drawn = new Map<string, Uint8Array>();
function icon(name: keyof typeof ICONS): Uint8Array {
  const { colorScheme } = document.documentElement.style; // appearance.ts sets it
  const dark = colorScheme === "dark" || (colorScheme !== "light" && matchMedia("(prefers-color-scheme: dark)").matches);
  const key = `${name} ${dark}`;
  const had = drawn.get(key);
  if (had) return had;
  const c = document.createElement("canvas");
  c.width = c.height = 36;
  const cx = c.getContext("2d")!;
  cx.translate(2, 2);
  cx.scale(32 / 24, 32 / 24);
  Object.assign(cx, { lineWidth: 1.8, lineCap: "round", lineJoin: "round", strokeStyle: dark ? "#e5e5ea" : "#3a3a3c" });
  cx.stroke(new Path2D(ICONS[name]));
  const png = Uint8Array.from(atob(c.toDataURL("image/png").split(",")[1]), (b) => b.charCodeAt(0));
  drawn.set(key, png);
  return png;
}

const line = () => PredefinedMenuItem.new({ item: "Separator" });

/** What only some items can do. */
function extras(ed: Ed): IconMenuItemOptions[] {
  const { st, s } = ed;
  const a = st.single;
  if (!a || a.locked) return [];
  const more: IconMenuItemOptions[] = [];
  if (a.type === "line" && a.cx != null) more.push({ id: "straighten", icon: icon("straighten"), text: "Straighten", action: () => s.update(a.id, { cx: null, cy: null }) });
  if (a.type === "text" && a.wrap) more.push({ id: "fit", icon: icon("fit"), text: "Fit the Words", action: () => s.update(a.id, { wrap: undefined }) });
  if (a.type === "step") more.push({ id: "restart", icon: icon("restart"), text: a.restart ? "Continue Numbering" : "Restart Numbering Here", action: () => s.setProp("restart", !a.restart) });
  if (hasAngle(a) && a.rotation) more.push({ id: "level", icon: icon("level"), text: "Make It Level", action: () => s.setAngle(0) });
  return more;
}

/** A dashed line at a joint of a tolerance stack, which `next` starts at. */
const dashItem = (ed: Ed, next: LineAnn): IconMenuItemOptions => ({ id: "dash", icon: icon("dash"), text: next.joint === undefined ? "Show Extension Line" : "Hide Extension Line", action: () => ed.stack.dash(next.id) });

/** Arrows into a tolerance stack and out of it, once the tool is found. */
function stackItems(ed: Ed): IconMenuItemOptions[] {
  const { picked, doc } = ed.st;
  const arrows = picked.filter((a) => a.type === "line" && !a.gap && !a.locked);
  const more: IconMenuItemOptions[] = [];
  if (ed.own.unlocked && arrows.some((a) => !inStack(a))) more.push({ id: "join", icon: icon("join"), text: "Add to Stack", enabled: arrows.some((a) => joins(a, doc.anns)), action: ed.stack.join });
  const { place, shift } = ed.stack;
  if (place && place.of > 1) {
    more.push({ id: "earlier", icon: icon("earlier"), text: "Move Earlier", accelerator: "Alt+Left", enabled: place.at > 0, action: () => shift(-1) });
    more.push({ id: "later", icon: icon("later"), text: "Move Later", accelerator: "Alt+Right", enabled: place.at < place.of - 1, action: () => shift(1) });
  }
  if (arrows.some(inStack)) more.push({ id: "leave", icon: icon("leave"), text: "Take Out of Stack", action: ed.stack.leave });
  return more;
}

/** `next`: it was opened on the joint of a tolerance stack where that one starts. */
export async function itemMenu(ed: Ed, a: Ann, next: LineAnn | null = null) {
  const { st, s, areaTool } = ed;
  const locked = st.picked.every((x) => x.locked);
  const more = [...(next ? [dashItem(ed, next)] : []), ...extras(ed), ...stackItems(ed)];
  const menu = await Menu.new({
    items: [
      { id: "copy", icon: icon("copy"), text: "Copy", accelerator: "Cmd+C", action: () => areaTool.copy() },
      { id: "paste", icon: icon("paste"), text: "Paste in Place", accelerator: "Cmd+Shift+V", enabled: !!areaTool.clip, action: () => areaTool.pasteInPlace() },
      { id: "duplicate", icon: icon("duplicate"), text: "Duplicate", accelerator: "Cmd+D", action: () => s.duplicateSelected() },
      await line(),
      { id: "forward", icon: icon("forward"), text: "Bring Forward", accelerator: "Cmd+]", action: () => s.reorder(1) },
      { id: "backward", icon: icon("backward"), text: "Send Backward", accelerator: "Cmd+[", action: () => s.reorder(-1) },
      await line(),
      { id: "group", icon: icon("group"), text: "Group", accelerator: "Cmd+G", enabled: st.canGroup, action: () => s.group() },
      { id: "ungroup", icon: icon("ungroup"), text: "Ungroup", accelerator: "Cmd+Shift+G", enabled: st.picked.some((x) => x.group), action: () => s.ungroup() },
      { id: "lock", icon: icon(locked ? "unlock" : "lock"), text: locked ? "Unlock" : "Lock", accelerator: "Cmd+L", action: () => s.toggleLock() },
      await line(),
      ...more,
      ...(more.length ? [await line()] : []),
      { id: "flatten", icon: icon("flatten"), text: "Flatten", action: () => ed.flat.flattenPicked() },
      { id: "flattenall", icon: icon("flatten"), text: "Flatten Everything", enabled: st.doc.anns.length > st.picked.length, action: () => ed.flat.flattenAll() },
      await line(),
      { id: "kind", icon: icon("kind"), text: `Select All ${kindOf(a).replace(/\b[a-z]/g, (c) => c.toUpperCase())}`, action: () => s.selectKind(a) },
      await line(),
      { id: "delete", icon: icon("delete"), text: "Delete", accelerator: "Backspace", action: () => s.removeSelected() },
    ],
  });
  await menu.popup();
}

/** Where there's no item, only a joint of a tolerance stack (`next`) or something `flat`tened. */
export async function pictureMenu(ed: Ed, next: LineAnn | null = null, flat: Flat | null = null) {
  const menu = await Menu.new({
    items: [
      ...(next ? [dashItem(ed, next)] : []),
      { id: "paste", icon: icon("paste"), text: "Paste in Place", accelerator: "Cmd+Shift+V", enabled: !!ed.areaTool.clip, action: () => ed.areaTool.pasteInPlace() },
      ...(flat || ed.st.doc.anns.length ? [await line()] : []),
      ...(flat ? [{ id: "unflatten", icon: icon("unflatten"), text: `Unflatten ${flat.name}`, enabled: !flat.over, action: () => ed.flat.unflatten(flat.at) }] : []),
      ...(ed.st.doc.anns.length ? [{ id: "flattenall", icon: icon("flatten"), text: "Flatten Everything", action: () => ed.flat.flattenAll() }] : []),
    ],
  });
  await menu.popup();
}
