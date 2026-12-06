import { describe, expect, it } from "vitest";
import {
  buildScriptList,
  countScriptWords,
  scriptNeighbors,
  scriptReadingOrder,
} from "./scriptList";

describe("script list grouping", () => {
  it("groups drafts by chapter and counts missing scripts", () => {
    const data = buildScriptList(
      [
        { id: "e2_1", title: "2.1 Ladrillo", chapter: "2" },
        { id: "e1_2", title: "1.2 Sin borrador", chapter: "1" },
        { id: "e1_1", title: "1.1 Inicio", chapter: "1" },
      ],
      [
        {
          id: "e2_1",
          path: "script/e2_1.md",
          title: "2.1 Ladrillo",
          mtimeMs: 20,
          decisions: 2,
          words: 100,
        },
        {
          id: "e1_1",
          path: "script/e1_1.md",
          title: "1.1 Inicio",
          mtimeMs: 10,
          decisions: 1,
          words: 50,
        },
      ],
    );

    expect(data.chapters.map((chapter) => chapter.label)).toEqual([
      "Capítulo 1",
      "Capítulo 2",
    ]);
    expect(data.chapters[0].rows[0].id).toBe("e1_1");
    expect(data.chapters[0].missing).toBe(1);
    expect(data.chapters[1].rows[0].id).toBe("e2_1");
    expect(data.drafts).toBe(2);
    expect(data.decisions).toBe(3);
    expect(data.words).toBe(150);
    expect(data.scenes).toBe(3);
  });

  it("keeps orphan scripts under Sin capítulo", () => {
    const data = buildScriptList(
      [],
      [
        {
          id: "extra",
          path: "script/extra.md",
          title: "Extra",
          mtimeMs: 1,
          decisions: 0,
          words: 5,
        },
      ],
    );
    expect(data.chapters).toHaveLength(1);
    expect(data.chapters[0].label).toBe("Sin capítulo");
    expect(data.chapters[0].rows[0].id).toBe("extra");
  });
});

describe("script reading order", () => {
  const scenes = [
    { id: "e2_1", title: "2.1 Ladrillo", chapter: "2" },
    { id: "e1_2", title: "1.2 Sin borrador", chapter: "1" },
    { id: "e1_1", title: "1.1 Inicio", chapter: "1" },
  ];

  it("orders drafts by chapter and title and skips scenes without a script", () => {
    const order = scriptReadingOrder(scenes, ["e2_1", "e1_1"]);
    expect(order).toEqual([
      { id: "e1_1", title: "1.1 Inicio" },
      { id: "e2_1", title: "2.1 Ladrillo" },
    ]);
  });

  it("keeps orphan scripts at the end, sorted by id", () => {
    const order = scriptReadingOrder(scenes, ["extra_b", "e1_1", "extra_a"]);
    expect(order.map((item) => item.id)).toEqual(["e1_1", "extra_a", "extra_b"]);
  });

  it("finds previous and next neighbours without inventing ends", () => {
    const order = scriptReadingOrder(scenes, ["e1_1", "e2_1", "extra_a"]);
    expect(scriptNeighbors(order, "e1_1")).toEqual({
      previous: null,
      next: { id: "e2_1", title: "2.1 Ladrillo" },
      index: 0,
      total: 3,
    });
    expect(scriptNeighbors(order, "extra_a")).toEqual({
      previous: { id: "e2_1", title: "2.1 Ladrillo" },
      next: null,
      index: 2,
      total: 3,
    });
    expect(scriptNeighbors(order, "e1_2")).toEqual({
      previous: null,
      next: null,
      index: -1,
      total: 3,
    });
  });
});

describe("script word count", () => {
  it("ignores front-matter, headings and technical tags", () => {
    const content = `---
id: e1_1
---

# Título

> [background] bg_claro

La lluvia golpea la ventana.

**Alex:** ¿Hay alguien?

> [choice] ¿Qué hacés?
> [option] Entrar -> e1_2
`;
    expect(countScriptWords(content)).toBe(8);
  });
});
