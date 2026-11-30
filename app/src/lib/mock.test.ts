import { afterEach, describe, expect, it, vi } from "vitest";
import { mockReadMediaAsset } from "./mock";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("browser fixture Media", () => {
  it("loads a known demo image through the fixture URL", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(new Uint8Array([1, 2, 3]), {
        headers: { "Content-Type": "image/png" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const asset = await mockReadMediaAsset(
      "the-midnight-relay",
      "media/backgrounds/bg_station_entrance.png",
    );

    expect(fetchMock).toHaveBeenCalledOnce();
    expect(asset.mime).toBe("image/png");
    expect(asset.size).toBe(3);
    expect(asset.dataBase64).toBe("AQID");
  });

  it("rejects missing fixture images without fetching", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      mockReadMediaAsset("the-midnight-relay", "media/backgrounds/missing.png"),
    ).rejects.toMatchObject({ code: "notFound" });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
