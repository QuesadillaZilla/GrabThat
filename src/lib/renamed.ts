// GrabThat used to be called Snapmark. Its saved choices (toolbar layout, styles, sort order)
// were stored under "snapmark." keys; copy them to "grabthat." once, so nothing resets.
// The web view's storage itself is moved to the new app identifier by src-tauri/src/rename.rs.
// Imported by the root layout, so it runs before any page reads these keys.

const OLD = "snapmark.";
const NEW = "grabthat.";

/** Moves every "snapmark." key to its "grabthat." name. A value already saved under the new
 *  name wins (it's newer); the old key goes either way, so this runs once. */
export function carryOver(store: Pick<Storage, "length" | "key" | "getItem" | "setItem" | "removeItem">) {
  // The keys first: removing while walking by index would skip some.
  const keys: string[] = [];
  for (let i = 0; i < store.length; i++) {
    const k = store.key(i);
    if (k?.startsWith(OLD)) keys.push(k);
  }
  for (const key of keys) {
    const value = store.getItem(key);
    const renamed = NEW + key.slice(OLD.length);
    if (value !== null && store.getItem(renamed) === null) store.setItem(renamed, value);
    store.removeItem(key);
  }
}

// Only in the app's web view (tests import carryOver alone).
if (typeof window !== "undefined") {
  try {
    carryOver(localStorage);
  } catch {
    // No storage: nothing to carry over.
  }
}
