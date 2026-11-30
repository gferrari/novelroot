import { describe, expect, it } from "vitest";
import { isProcessAlive, sessionExitReason } from "../src/session.ts";

describe("MCP app session lifecycle", () => {
  it("keeps running before the app has ever published a session", () => {
    expect(sessionExitReason(null, false)).toBeNull();
  });

  it("exits when the app marks the session inactive", () => {
    expect(
      sessionExitReason({ v: 1, active: false, pid: 10, at: 1 }, true),
    ).toBe("inactive");
  });

  it("exits when the app PID is gone", () => {
    expect(
      sessionExitReason(
        { v: 1, active: true, pid: 10, at: 1 },
        true,
        () => false,
      ),
    ).toBe("dead");
  });

  it("exits if the marker disappears after it was seen", () => {
    expect(sessionExitReason(null, true)).toBe("gone");
  });

  it("recognizes the current process as alive", () => {
    expect(isProcessAlive(process.pid)).toBe(true);
  });
});
