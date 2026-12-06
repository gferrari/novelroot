import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "../../i18n/I18nProvider";
import type { EntitySchema } from "../../lib/schema/types";
import { EntityReadView } from "./EntityReadView";

const schema: EntitySchema = {
  kind: "scene",
  folder: "structure",
  label: "Escenas",
  singular: "Escena",
  titleKey: "title",
  fields: [
    { key: "title", label: "Título visible", type: "text" },
    { key: "location", label: "Lugar oculto si vacío", type: "text" },
    { key: "deaths", label: "Muertes", type: "number" },
    { key: "route", label: "Ruta en blanco", type: "text" },
  ],
  sections: [
    { key: "summary", heading: "Summary", label: "Resumen visible", type: "text" },
    { key: "wants", heading: "Wants", label: "Qué quiere oculto", type: "text" },
    { key: "beats", heading: "Beats", label: "Pasos visibles", type: "list", listStyle: "ordered" },
    { key: "notes", heading: "Notes", label: "Notas ocultas", type: "list" },
  ],
};

function memoryStorage() {
  return {
    getItem: () => null,
    setItem: () => undefined,
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("EntityReadView", () => {
  it("shows only loaded fields and sections, without empty placeholders", () => {
    vi.stubGlobal("localStorage", memoryStorage());
    const html = renderToStaticMarkup(
      <I18nProvider>
        <EntityReadView
          schema={schema}
          values={{
            title: "1.1 Inicio",
            location: "   ",
            deaths: "0",
            route: "",
            summary: "Empieza la novela.",
            wants: " ",
            beats: ["Paso uno", "Paso dos"],
            notes: [],
          }}
        />
      </I18nProvider>,
    );

    expect(html).toContain("Título visible");
    expect(html).toContain("1.1 Inicio");
    expect(html).toContain("Muertes");
    expect(html).toContain("Resumen visible");
    expect(html).toContain("Empieza la novela.");
    expect(html).toContain("Pasos visibles");
    expect(html).not.toContain("Lugar oculto si vacío");
    expect(html).not.toContain("Ruta en blanco");
    expect(html).not.toContain("Qué quiere oculto");
    expect(html).not.toContain("Notas ocultas");
    expect(html).not.toContain("entity-read__empty");
  });
});
