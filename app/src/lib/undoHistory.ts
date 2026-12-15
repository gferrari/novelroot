/**
 * Undo history for editors that keep their value as one string.
 *
 * Consecutive edits that carry the same merge key (typing in one field) fold
 * into a single step, so undo reverts a whole burst instead of a keystroke.
 */

export type UndoHistory = {
  past: string[];
  future: string[];
  lastAt: number;
  lastKey: string | null;
};

export const UNDO_LIMIT = 120;
export const UNDO_MERGE_MS = 900;

export function createUndoHistory(): UndoHistory {
  return { past: [], future: [], lastAt: 0, lastKey: null };
}

/** Records `current` before a change is applied; same-key edits merge. */
export function recordUndo(
  state: UndoHistory,
  current: string,
  mergeKey?: string,
  now = Date.now(),
): void {
  const merge =
    mergeKey !== undefined && mergeKey === state.lastKey && now - state.lastAt < UNDO_MERGE_MS;
  if (!merge) {
    state.past.push(current);
    if (state.past.length > UNDO_LIMIT) state.past.shift();
    state.future = [];
  }
  state.lastAt = now;
  state.lastKey = mergeKey ?? null;
}

/** Content to restore, or null when there is nothing to undo. */
export function undoStep(state: UndoHistory, current: string): string | null {
  const previous = state.past.pop();
  if (previous === undefined) return null;
  state.future.push(current);
  state.lastKey = null;
  return previous;
}

/** Content to restore, or null when there is nothing to redo. */
export function redoStep(state: UndoHistory, current: string): string | null {
  const next = state.future.pop();
  if (next === undefined) return null;
  state.past.push(current);
  state.lastKey = null;
  return next;
}
