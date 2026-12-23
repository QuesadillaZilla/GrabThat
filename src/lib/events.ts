// Listening for an app event from a component: `listen` answers with a promise of the
// unlisten function, so every component kept the promise and unwrapped it on teardown.
// `onEvent` does that once, and its cleanup works even before the listener is in place.
import { listen } from "@tauri-apps/api/event";

/** Calls `handler` with each event's payload until the returned function is called. */
export function onEvent<T = unknown>(name: string, handler: (payload: T) => void): () => void {
  const un = listen<T>(name, (e) => handler(e.payload));
  un.catch((e) => console.error(`listening for ${name} failed`, e));
  return () => {
    un.then((f) => f(), () => {});
  };
}
