import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { MarkdownText } from "../components/MarkdownText";

describe("MarkdownText", () => {
  it("renders headings, bold text and ordered lists instead of raw markdown", () => {
    const html = renderToStaticMarkup(
      <MarkdownText
        text={`### Lo que sostenemos\n\n1. **La red reconstruye cuerpos.** No cura.\n2. **La réplica habla normal.** No adorna.`}
      />,
    );
    expect(html).toContain("markdown-text__heading");
    expect(html).toContain("La red reconstruye cuerpos.");
    expect(html).toContain("<strong>La red reconstruye cuerpos.</strong>");
    expect(html).toContain("<ol");
    expect(html).not.toContain("###");
    expect(html).not.toContain("**");
  });

  it("keeps unmatched markdown characters and renders unordered lists", () => {
    const html = renderToStaticMarkup(
      <MarkdownText text={`- Uno\n- Dos con *énfasis*\n\nTexto con **negrita** y \`código\`.`} />,
    );
    expect(html).toContain("<ul");
    expect(html).toContain("<em>énfasis</em>");
    expect(html).toContain("<strong>negrita</strong>");
    expect(html).toContain("<code>código</code>");
  });
});
