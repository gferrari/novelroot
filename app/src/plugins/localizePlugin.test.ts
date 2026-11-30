import { describe, expect, it } from "vitest";
import { en } from "../i18n/en";
import { zhCN } from "../i18n/zh-CN";
import { clockPlugin } from "./clock";
import { localizePlugin } from "./localizePlugin";
import { pomodoroPlugin } from "./pomodoro";
import { quickCapturePlugin } from "./quickCapture";

describe("plugin localization", () => {
  it("translates the clock without changing setting values", () => {
    const plugin = localizePlugin(clockPlugin, en);
    expect(plugin.name).toBe("Clock");
    expect(plugin.description).toContain("local time");
    expect(plugin.settings?.[0]).toMatchObject({
      key: "format",
      label: "Format",
      defaultValue: "24",
      options: [
        { value: "24", label: "24-hour" },
        { value: "12", label: "12-hour" },
      ],
    });
  });

  it("localizes Pomodoro units in Chinese", () => {
    const plugin = localizePlugin(pomodoroPlugin, zhCN);
    expect(plugin.name).toBe("番茄钟");
    expect(plugin.settings?.[0]).toMatchObject({
      key: "focusMinutes",
      defaultValue: "25",
      options: [
        { value: "15", label: "15 分钟" },
        { value: "25", label: "25 分钟" },
        { value: "50", label: "50 分钟" },
      ],
    });
  });

  it("translates Quick Capture copy", () => {
    expect(localizePlugin(quickCapturePlugin, en)).toMatchObject({
      id: "quickCapture",
      name: "Quick Capture",
      description: expect.stringContaining("notes/quick-capture.md"),
    });
  });
});
