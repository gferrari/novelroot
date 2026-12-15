import { describe, expect, it } from "vitest";
import {
  createUndoHistory,
  redoStep,
  recordUndo,
  UNDO_LIMIT,
  UNDO_MERGE_MS,
  undoStep,
} from "./undoHistory";

describe("undoHistory", () => {
  it("undoes and redoes a single change", () => {
    const state = createUndoHistory();
    recordUndo(state, "a", undefined, 1000);
    expect(undoStep(state, "b")).toBe("a");
    expect(undoStep(state, "a")).toBeNull();
    expect(redoStep(state, "a")).toBe("b");
    expect(redoStep(state, "b")).toBeNull();
  });

  it("merges a typing burst in the same field into one step", () => {
    const state = createUndoHistory();
    recordUndo(state, "a", "field:1", 1000);
    recordUndo(state, "ab", "field:1", 1100);
    recordUndo(state, "abc", "field:1", 1200);
    expect(undoStep(state, "abc")).toBe("a");
    expect(state.past).toHaveLength(0);
  });

  it("splits when the field changes or the burst pauses", () => {
    const state = createUndoHistory();
    recordUndo(state, "a", "field:1", 1000);
    recordUndo(state, "ab", "field:2", 1100);
    recordUndo(state, "abc", "field:2", 1100 + UNDO_MERGE_MS + 1);
    expect(undoStep(state, "abcd")).toBe("abc");
    expect(undoStep(state, "abc")).toBe("ab");
    expect(undoStep(state, "ab")).toBe("a");
  });

  it("a structural change drops the redo branch", () => {
    const state = createUndoHistory();
    recordUndo(state, "a", undefined, 1000);
    expect(undoStep(state, "b")).toBe("a");
    recordUndo(state, "a", undefined, 2000);
    expect(redoStep(state, "c")).toBeNull();
  });

  it("caps the history", () => {
    const state = createUndoHistory();
    for (let index = 0; index < UNDO_LIMIT + 10; index += 1) {
      recordUndo(state, `v${index}`, undefined, index);
    }
    expect(state.past).toHaveLength(UNDO_LIMIT);
    expect(state.past[0]).toBe("v10");
  });
});
