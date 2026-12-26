// Listening for an app event from a component: `listen` answers with a promise of the
// unlisten function, so every component kept the promise and unwrapped it on teardown.
// `onEvent` does that once, and its cleanup works even before the listener is in place.
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

/** Calls `handler` with each event's payload until the returned function is called. `say`: tells
 *  the app once it's listening, in the windows made when they're needed (windows.rs). */
export function onEvent<T = unknown>(name: string, handler: (payload: T) => void, say = false): () => void {
  const un = listen<T>(name, (e) => handler(e.payload));
  un.catch((e) => console.error(`listening for ${name} failed`, e));
  if (say) un.then(() => invoke("window_listening")).catch((e) => console.error("not said to be listening", e));
  return () => {
    un.then((f) => f(), () => {});
  };
}

/** Answers the app when it asks whether this page is still alive (alive.rs), in the windows only
 *  their page can close. */
export const answerPings = () => onEvent<number>("page:ping", (n) => void invoke("page_pong", { n }).catch((e) => console.error("no answer sent", e)));
