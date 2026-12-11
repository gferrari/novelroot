import { describe, expect, it } from "vitest";
import type { EntitySummary } from "./schema/entity";
import {
  anchorLineForExcerpt,
  capAnchoredExcerpt,
  excerptRangeInText,
  findAnchorMatches,
  noteTitleFromBody,
  readingNotesForScript,
  type ReadingNote,
} from "./scriptAnchors";

function summary(id: string, values: EntitySummary["values"]): EntitySummary {
  return { id, title: id, path: `notes/${id}.md`, values, mtimeMs: 0 };
}

function note(id: string, anchorText: string): ReadingNote {
  return {
    id,
    title: id,
    body: `nota ${id}`,
    target: "script/e1_1.md",
    status: "open",
    anchorLine: 1,
    anchorText,
  };
}

describe("readingNotesForScript", () => {
  it("keeps anchored notes for this script and maps their fields", () => {
    const notes = readingNotesForScript(
      [
        summary("n2", {
          title: "Segunda",
          target: "script/e1_1.md",
          status: "open",
          body: "nota dos",
          anchorLine: "9",
          anchorText: "segundo fragmento",
        }),
        summary("n1", {
          title: "Primera",
          target: "script/e1_1.md",
          status: "done",
          body: "nota uno",
          anchorLine: "3",
          anchorText: "primer fragmento",
        }),
        summary("otra-escena", {
          title: "Otra",
          target: "script/e2_1.md",
          body: "no",
          anchorLine: "1",
          anchorText: "primer fragmento",
        }),
        summary("sin-ancla", {
          title: "Sin ancla",
          target: "script/e1_1.md",
          body: "nota común",
        }),
        summary("por-id", {
          title: "Por id",
          target: "e1_1",
          body: "nota por id",
          anchorLine: "5",
          anchorText: "fragmento por id",
        }),
      ],
      "script/e1_1.md",
    );
    // n1 is resolved: it no longer marks the script.
    expect(notes.map((entry) => entry.id)).toEqual(["por-id", "n2"]);
    expect(notes[0]).toMatchObject({
      body: "nota por id",
      status: "open",
      anchorLine: 5,
      anchorText: "fragmento por id",
    });
  });
});

describe("excerptRangeInText", () => {
  it("finds exact substrings", () => {
    expect(excerptRangeInText("uno dos tres", "dos")).toEqual({ start: 4, end: 7 });
  });

  it("matches across collapsed whitespace and maps back to original offsets", () => {
    const text = "La lluvia\n  golpea la ventana.";
    const range = excerptRangeInText(text, "lluvia golpea");
    expect(range).not.toBeNull();
    expect(text.slice(range!.start, range!.end)).toBe("lluvia\n  golpea");
  });

  it("returns null when the excerpt is absent", () => {
    expect(excerptRangeInText("uno dos", "tres")).toBeNull();
  });
});

describe("anchorLineForExcerpt", () => {
  const content = [
    "---",
    "id: e1_1",
    "---",
    "",
    "# 1.1 Inicio",
    "",
    "La lluvia golpea la ventana.",
    "",
    "**Nora:** ¿Hay alguien ahí?",
  ].join("\n");

  it("reports the 1-based line inside the script body", () => {
    expect(anchorLineForExcerpt(content, "golpea la ventana")).toBe(7);
    expect(anchorLineForExcerpt(content, "¿Hay alguien ahí?")).toBe(9);
  });

  it("skips the derived heading when the same words appear there", () => {
    const withHeading = content.replace("# 1.1 Inicio", "# La lluvia golpea");
    expect(anchorLineForExcerpt(withHeading, "La lluvia golpea")).toBe(7);
  });

  it("falls back to line 1 when not found", () => {
    expect(anchorLineForExcerpt(content, "texto que no está")).toBe(1);
  });
});

describe("findAnchorMatches", () => {
  it("assigns each note to the first item containing its excerpt", () => {
    const matches = findAnchorMatches(
      [
        { key: "d:0", text: "Este diálogo es muy frío." },
        { key: "d:1", text: "Este diálogo es muy frío también." },
      ],
      [note("b", "muy frío también"), note("a", "muy frío")],
    );
    expect(matches.get("d:0")).toMatchObject([{ start: 16, end: 24, note: { id: "a" } }]);
    expect(matches.get("d:1")).toMatchObject([{ note: { id: "b" } }]);
  });

  it("anchors a selection that spans two paragraphs", () => {
    const first = "Entre los árboles, un cartel. La lluvia ya lo está borrando.";
    const second = "El cartel. Sigo manejando hacia el cartel.";
    const matches = findAnchorMatches(
      [
        { key: "n:0", text: first },
        { key: "n:1", text: second },
      ],
      [note("span", "La lluvia ya lo está borrando.\n\nEl cartel. Sigo")],
    );
    const [start] = matches.get("n:0") ?? [];
    const [end] = matches.get("n:1") ?? [];
    expect(start.note.id).toBe("span");
    expect(first.slice(start.start, start.end)).toBe("La lluvia ya lo está borrando.");
    expect(end.note.id).toBe("span");
    expect(second.slice(end.start, end.end)).toBe("El cartel. Sigo");
  });

  it("lets the longer excerpt claim an overlapping range", () => {
    const matches = findAnchorMatches(
      [{ key: "n:0", text: "uno dos tres cuatro" }],
      [note("corta", "dos tres"), note("larga", "uno dos tres")],
    );
    expect(matches.get("n:0")).toHaveLength(1);
    expect(matches.get("n:0")?.[0].note.id).toBe("larga");
  });
});

describe("note text helpers", () => {
  it("derives a bounded title from the first non-empty line", () => {
    expect(noteTitleFromBody("\n  este diálogo es muy frío  \nmejorarlo")).toBe(
      "este diálogo es muy frío",
    );
    expect(noteTitleFromBody("")).toBe("Nota");
    const long = noteTitleFromBody("x".repeat(200));
    expect(long.length).toBe(80);
    expect(long.endsWith("…")).toBe(true);
  });

  it("caps long excerpts without trimming inner text", () => {
    expect(capAnchoredExcerpt("  abc  ")).toBe("abc");
    expect(capAnchoredExcerpt("y".repeat(700), 600)).toHaveLength(600);
  });
});
