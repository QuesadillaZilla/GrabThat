// Moving the whole library in or out as one file (PRD LB-17), for Settings and the welcome. The
// work is in transfer.rs; what the pages keep for themselves is handed over from here.
import { invoke } from "@tauri-apps/api/core";
import { onEvent } from "./events";
import { keep, kept } from "./pageSettings";

export interface Look {
  path: string;
  made: number;
  captures: number;
  new: number;
  same: number;
  both: number;
  missing: number;
  needs: number;
  free: number;
}
export interface Exported {
  path: string;
  captures: number;
  missing: number;
  bytes: number;
}
export interface Brought {
  added: number;
  same: number;
  both: number;
  missing: number;
  pages: Record<string, string> | null;
  problem: string | null;
}

type Step =
  | { at: "start" }
  | { at: "working"; what: "out" | "look" | "in"; stopping?: boolean }
  | { at: "saved"; got: Exported }
  | { at: "found"; look: Look }
  | { at: "in"; got: Brought };

export class Move {
  step = $state.raw<Step>({ at: "start" });
  problem = $state("");
  /** 0 to 1. */
  far = $state(0);
  /** Bring the settings in too. */
  setup = $state(true);

  watch = () => onEvent<[number, number]>("transfer:progress", ([done, of]) => (this.far = of ? done / of : 0));

  async #run<T>(what: "out" | "look" | "in", work: () => Promise<T | null>, then: (got: T) => Step, back: Step = { at: "start" }) {
    if (this.step.at === "working") return;
    this.problem = "";
    this.far = 0;
    this.step = { at: "working", what };
    try {
      const got = await work();
      this.step = got ? then(got) : back;
    } catch (e) {
      this.problem = String(e);
      this.step = back;
    }
  }

  out = () => this.#run("out", () => invoke<Exported | null>("transfer_export", { pages: kept(localStorage) }), (got) => ({ at: "saved", got }));

  /** Picks a file and looks inside. `mine` is how many captures there are here. */
  look = (mine: number) =>
    this.#run("look", () => invoke<Look | null>("transfer_look"), (look) => {
      // On a Mac that's in use its own settings are left alone unless asked.
      this.setup = mine === 0;
      return { at: "found", look };
    });

  bring() {
    const now = this.step;
    if (now.at !== "found") return;
    return this.#run(
      "in",
      async () => {
        const got = await invoke<Brought | null>("transfer_import", { path: now.look.path, setup: this.setup });
        if (got?.pages) keep(localStorage, got.pages);
        return got;
      },
      (got) => ({ at: "in", got }),
      now,
    );
  }

  stop() {
    if (this.step.at === "working") this.step = { ...this.step, stopping: true };
    invoke("transfer_stop").catch(() => {});
  }

  reset() {
    this.problem = "";
    this.step = { at: "start" };
  }
}
