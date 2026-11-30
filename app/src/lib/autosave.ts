export const AUTOSAVE_DELAY_MS = 1000;

export type AutosaveResult = "saved" | "conflict" | "error" | "skipped";

type SaveTask = () => Promise<AutosaveResult>;

export type AutosaveAdapter = {
  save: SaveTask;
  dirty: () => boolean;
  /** Increments on every author edit, never as a side effect of saving. */
  revision: () => number;
  /** Conflicts require an explicit Reload or Overwrite choice. */
  blocked: () => boolean;
};

/**
 * Owns the debounce and coalesces manual/automatic saves for one open buffer.
 * It deliberately knows nothing about Markdown or IPC: the editor supplies the
 * one existing save operation and reports its outcome.
 */
export class AutosaveController {
  private enabled = true;
  private paused = false;
  private inactive = false;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private running: Promise<AutosaveResult> | null = null;
  private runningRevision = 0;
  private discardedRevision: number | null = null;

  constructor(private readonly adapter: AutosaveAdapter) {}

  configure(enabled: boolean, paused: boolean, inactive: boolean): void {
    const wasEnabled = this.enabled;
    const wasInactive = this.inactive;
    this.enabled = enabled;
    this.paused = paused;
    this.inactive = inactive;

    if (!this.canSchedule()) {
      this.cancel();
    } else if ((!wasEnabled && enabled) || (wasInactive && !inactive)) {
      this.schedule();
    }

    // A hidden view/panel must flush, but Lectura mode must only cancel.
    if (!wasInactive && inactive && enabled && !paused) {
      void this.flush(true);
    }
  }

  schedule = (): void => {
    this.cancel();
    if (!this.canSchedule()) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.flush();
    }, AUTOSAVE_DELAY_MS);
  };

  cancel = (): void => {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
  };

  save = async (force = false, override?: SaveTask): Promise<AutosaveResult> => {
    this.cancel();
    if (this.paused) return "skipped";

    while (this.running) {
      const current = await this.running;
      if (!force && !this.adapter.dirty()) return current;
    }

    if (!force && this.adapter.blocked()) return "conflict";
    if (!force && !this.adapter.dirty()) return "skipped";
    return this.start(override ?? this.adapter.save);
  };

  flush = async (includeInactive = false): Promise<AutosaveResult> => {
    this.cancel();

    const canFlush = () => this.canFlush(includeInactive) && !this.wasDiscarded();
    let result: AutosaveResult;
    let revision: number;
    if (this.running) {
      revision = this.runningRevision;
      result = await this.running;
    } else {
      if (!canFlush()) return "skipped";
      if (this.adapter.blocked()) return "conflict";
      if (!this.adapter.dirty()) return "skipped";
      revision = this.adapter.revision();
      result = await this.start(this.adapter.save);
    }

    // The author may have kept typing while an atomic write was in flight.
    while (
      canFlush() &&
      !this.adapter.blocked() &&
      result === "saved" &&
      this.adapter.dirty() &&
      this.adapter.revision() !== revision
    ) {
      if (this.running) {
        revision = this.runningRevision;
        result = await this.running;
      } else {
        revision = this.adapter.revision();
        result = await this.start(this.adapter.save);
      }
    }
    return result;
  };

  wait = async (): Promise<AutosaveResult | "skipped"> =>
    this.running ? await this.running : "skipped";

  discard = (): void => {
    this.cancel();
    this.discardedRevision = this.adapter.revision();
  };

  dispose = (): Promise<AutosaveResult> => this.flush(true);

  private wasDiscarded(): boolean {
    return this.discardedRevision === this.adapter.revision();
  }

  private canSchedule(): boolean {
    return this.enabled && !this.paused && !this.inactive && !this.wasDiscarded();
  }

  private canFlush(includeInactive: boolean): boolean {
    // Lifecycle flushes may include a just-hidden view; ambient events may not.
    return this.enabled && !this.paused && (includeInactive || !this.inactive);
  }

  private async start(task: SaveTask): Promise<AutosaveResult> {
    this.runningRevision = this.adapter.revision();
    const running = Promise.resolve()
      .then(task)
      .catch((): AutosaveResult => "error");
    this.running = running;
    try {
      return await running;
    } finally {
      if (this.running === running) this.running = null;
    }
  }
}

type AutosaveRegistration = {
  flush: () => Promise<AutosaveResult>;
  dirty: () => boolean;
  discard: () => void;
};

const autosaves = new Set<AutosaveRegistration>();

export function registerAutosave(
  flush: () => Promise<AutosaveResult>,
  dirty: () => boolean,
  discard: () => void,
): () => void {
  const registration = { flush, dirty, discard };
  autosaves.add(registration);
  return () => autosaves.delete(registration);
}

export type AutosaveFlushSummary = {
  results: AutosaveResult[];
  dirty: boolean;
};

/** Flushes every mounted editor through its existing per-path save operation. */
export async function flushAllAutosaves(): Promise<AutosaveFlushSummary> {
  const registrations = [...autosaves];
  const results = await Promise.all(
    registrations.map(async ({ flush }) => {
      try {
        return await flush();
      } catch {
        return "error" as const;
      }
    }),
  );
  return {
    results,
    dirty: registrations.some(({ dirty }) => dirty()),
  };
}

/** Used only after the author explicitly confirms discarding unsaved changes. */
export function discardAllAutosaves(): void {
  for (const { discard } of autosaves) discard();
}
