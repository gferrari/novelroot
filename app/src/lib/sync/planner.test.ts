import { describe, expect, it } from "vitest";
import { decide } from "./planner";

describe("sync planner deletions", () => {
  it("propagates a remote deletion to an untouched local copy", () => {
    expect(decide("notes/a.md", "B", null, "B", "B").action).toBe("deleteLocal");
  });

  it("keeps a locally edited copy when the remote was deleted", () => {
    expect(decide("notes/a.md", "edit", null, "B", "B").action).toBe("upload");
  });

  it("restores a missing remote file when there is no tombstone", () => {
    expect(decide("notes/a.md", "B", null, "B").action).toBe("upload");
    expect(decide("structure/s.md", "B", null, "B").action).toBe("upload");
  });

  it("propagates a local deletion of a shared note to an untouched remote copy", () => {
    expect(decide("notes/a.md", null, "B", "B").action).toBe("deleteRemote");
  });

  it("restores non-shared files deleted locally instead of deleting the remote", () => {
    expect(decide("structure/s.md", null, "B", "B").action).toBe("download");
  });

  it("propagates a recent local archive of a non-shared file", () => {
    expect(decide("script/c1_12.md", null, "B", "B", null, true).action).toBe("deleteRemote");
    expect(decide("structure/c1_12.md", null, "B", "B", null, true).action).toBe("deleteRemote");
  });

  it("preserves a remote copy edited after the local archive", () => {
    expect(decide("script/c1_12.md", null, "edit", "B", null, true).action).toBe("download");
  });

  it("does not delete an unknown remote file just because an archive exists", () => {
    expect(decide("script/c1_12.md", null, "R", null, null, true).action).toBe("download");
  });

  it("restores a remote copy that changed after the local deletion", () => {
    expect(decide("notes/a.md", null, "edit", "B").action).toBe("download");
  });

  it("never deletes an unknown pair on a hunch", () => {
    expect(decide("notes/a.md", "L", null, null).action).toBe("upload");
    expect(decide("notes/a.md", null, "R", null).action).toBe("download");
  });

  it("uses the tombstone to delete an untouched stale copy", () => {
    expect(decide("notes/a.md", "old", null, null, "old").action).toBe("deleteLocal");
  });

  it("preserves a copy edited after its tombstone", () => {
    expect(decide("notes/a.md", "edited", null, null, "old").action).toBe("upload");
  });

  it("keeps the ordinary three-way table when both sides exist", () => {
    expect(decide("notes/a.md", "same", "same", "same").action).toBe("none");
    expect(decide("notes/a.md", "B", "B", "B").action).toBe("none");
    expect(decide("notes/a.md", "B", "R", "B").action).toBe("download");
    expect(decide("notes/a.md", "L", "B", "B").action).toBe("upload");
    expect(decide("notes/a.md", "L", "R", "B").action).toBe("conflict");
    expect(decide("notes/a.md", "L", "R", null).action).toBe("conflict");
    expect(decide("notes/a.md", null, null, "B").action).toBe("none");
  });
});
