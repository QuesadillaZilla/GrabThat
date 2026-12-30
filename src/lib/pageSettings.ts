// The settings the pages keep for themselves in localStorage, for moving them to another Mac.
const OURS = "grabthat.";
/** About this Mac alone: whether the opening was played. */
const STAYS = ["grabthat.opened"];
const moves = (key: string) => key.startsWith(OURS) && !STAYS.includes(key);

/** What the pages keep, by key. */
export const kept = (from: Storage) => Object.fromEntries(Object.keys(from).filter(moves).map((k) => [k, from.getItem(k)!]));

/** Puts another Mac's in its place. Whatever it didn't have goes back to how it starts. */
export function keep(to: Storage, pages: Record<string, string>) {
  for (const k of Object.keys(to).filter(moves)) to.removeItem(k);
  for (const [k, v] of Object.entries(pages)) if (moves(k) && typeof v === "string") to.setItem(k, v);
}
