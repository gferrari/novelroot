import type {
  EntitySchema,
  EntityValue,
  EntityValues,
  SectionSpec,
} from "./schema/types.ts";

export type FrontMatterEntry = {
  key: string;
  raw: string;
  value: string;
};

export type DocumentSection = {
  heading: string;
  body: string;
  /** Exact section lines, including separators before the next heading. */
  raw: string;
};

export type ParsedEntity = {
  eol: "\n" | "\r\n";
  raw: string;
  hasFrontMatter: boolean;
  frontMatterRaw: string[];
  frontMatter: FrontMatterEntry[];
  preamble: string;
  preambleRaw: string[];
  sections: DocumentSection[];
};

const KEY_LINE = /^([A-Za-z0-9_-]+):\s*(.*)$/;

function unquote(value: string): string {
  const text = value.trim();
  const quote = text[0];
  if (
    (quote === '"' && text.endsWith('"')) ||
    (quote === "'" && text.endsWith("'"))
  ) {
    const inner = text.slice(1, -1);
    if (quote === "'") {
      return inner.replace(/\\(["\\])/g, (_, escaped: string) => escaped);
    }
    const escapes: Record<string, string> = {
      '"': '"',
      "\\": "\\",
      n: "\n",
      r: "\r",
      t: "\t",
    };
    return inner.replace(/\\(["\\nrt])/g, (_, escaped: string) => escapes[escaped]);
  }
  return text;
}

function parseKeyLine(line: string): { key: string; value: string } | null {
  const match = line.match(KEY_LINE);
  if (!match) return null;
  return { key: match[1], value: unquote(match[2]) };
}

function trimBlankEdges(lines: string[]): string {
  let start = 0;
  let end = lines.length;
  while (start < end && lines[start].trim() === "") start += 1;
  while (end > start && lines[end - 1].trim() === "") end -= 1;
  return lines.slice(start, end).join("\n");
}

export function parseEntity(raw: string): ParsedEntity {
  const eol: "\n" | "\r\n" = raw.includes("\r\n") ? "\r\n" : "\n";
  const lines = raw.split(/\r?\n/);
  let index = 0;
  let hasFrontMatter = false;
  const frontMatterRaw: string[] = [];
  const frontMatter: FrontMatterEntry[] = [];

  if (lines[0]?.trim() === "---") {
    hasFrontMatter = true;
    index = 1;
    while (index < lines.length && lines[index].trim() !== "---") {
      const line = lines[index];
      frontMatterRaw.push(line);
      const parsed = parseKeyLine(line);
      if (parsed) {
        frontMatter.push({ key: parsed.key, raw: line, value: parsed.value });
      }
      index += 1;
    }
    if (index < lines.length) index += 1; // closing ---
  }

  const bodyLines = lines.slice(index);
  const firstSection = bodyLines.findIndex((line) => /^##\s+/.test(line));
  const preambleRaw =
    firstSection === -1 ? bodyLines : bodyLines.slice(0, firstSection);
  const preamble = trimBlankEdges(preambleRaw);

  const sections: DocumentSection[] = [];
  if (firstSection !== -1) {
    let heading = "";
    let body: string[] = [];
    let sectionStart = firstSection;
    for (let i = firstSection; i < bodyLines.length; i += 1) {
      const match = bodyLines[i].match(/^##\s+(.+?)\s*$/);
      if (match) {
        if (heading) {
          sections.push({
            heading,
            body: trimBlankEdges(body),
            raw: bodyLines.slice(sectionStart, i).join("\n"),
          });
        }
        heading = match[1];
        body = [];
        sectionStart = i;
      } else {
        body.push(bodyLines[i]);
      }
    }
    if (heading) {
      sections.push({
        heading,
        body: trimBlankEdges(body),
        raw: bodyLines.slice(sectionStart).join("\n"),
      });
    }
  }

  return {
    eol,
    raw,
    hasFrontMatter,
    frontMatterRaw,
    frontMatter,
    preamble,
    preambleRaw,
    sections,
  };
}

export function frontMatterValue(parsed: ParsedEntity, key: string): string {
  return parsed.frontMatter.find((entry) => entry.key === key)?.value ?? "";
}

export function parseList(body: string): string[] {
  if (!body.trim()) return [];
  const lines = body.split(/\r?\n/);
  const hasBullets = lines.some((line) => /^\s*(?:[-*+]|\d+[.)])\s+/.test(line));
  if (!hasBullets) {
    return lines.map((line) => line.trim()).filter(Boolean);
  }

  const items: string[] = [];
  let current: { indent: number; lines: string[] } | null = null;
  const flush = () => {
    if (!current) return;
    const value = current.lines.join("\n").trim();
    if (value) items.push(value);
    current = null;
  };

  for (const line of lines) {
    const bullet = line.match(/^(\s*)(?:[-*+]|\d+[.)])\s+(.*)$/);
    if (bullet && (!current || bullet[1].length <= current.indent)) {
      flush();
      current = { indent: bullet[1].length, lines: [bullet[2].trim()] };
    } else if (current) {
      // Continuations, nested bullets, indented code and internal blank lines
      // belong to the current item. Keep their bytes instead of dropping them.
      current.lines.push(line);
    } else if (line.trim()) {
      items.push(line.trim());
    }
  }
  flush();
  return items;
}

function sectionValue(
  parsed: ParsedEntity,
  section: SectionSpec,
): EntityValue {
  const found = parsed.sections.find(
    (candidate) => candidate.heading.toLowerCase() === section.heading.toLowerCase(),
  );
  if (!found) return section.type === "list" ? [] : "";
  return section.type === "list" ? parseList(found.body) : found.body;
}

export function buildValues(
  parsed: ParsedEntity,
  schema: EntitySchema,
  fallbackId: string,
): EntityValues {
  const values: EntityValues = {};

  for (const field of schema.fields) {
    if (field.key === "id") {
      values.id = frontMatterValue(parsed, "id") || fallbackId;
    } else if (field.key === "type") {
      values.type = frontMatterValue(parsed, "type") || schema.kind;
    } else {
      values[field.key] = frontMatterValue(parsed, field.key);
    }
  }

  for (const section of schema.sections) {
    values[section.key] = sectionValue(parsed, section);
  }

  return values;
}

function serializeList(section: SectionSpec, value: EntityValue): string {
  const items = Array.isArray(value)
    ? value
    : String(value ?? "")
        .split(/\r?\n/)
        .map((line) => line.replace(/^\s*(?:[-*+]|\d+[.)])\s+/, ""))
        .filter(Boolean);
  const clean = items
    .map((item) => String(item).replace(/\r\n?/g, "\n").trim())
    .filter(Boolean);
  return clean
    .map((item, index) => {
      const [first, ...continuation] = item.split("\n");
      const marker = section.listStyle === "ordered" ? `${index + 1}.` : "-";
      return `${marker} ${first}${continuation.length > 0 ? `\n${continuation.join("\n")}` : ""}`;
    })
    .join("\n");
}

export function serializeSection(section: SectionSpec, value: EntityValue): string {
  if (section.type === "list") return serializeList(section, value);
  return String(value ?? "").trim();
}

export function formatFrontMatterValue(value: string): string {
  const text = value.trim();
  if (text === "") return '""';
  if (/^-?\d+(\.\d+)?$/.test(text)) return text;
  if (/^(true|false)$/i.test(text)) return text.toLowerCase();
  if (/^[A-Za-z0-9_./-]+$/.test(text)) return text;
  const escapes: Record<string, string> = {
    "\\": "\\\\",
    '"': '\\"',
    "\r": "\\r",
    "\n": "\\n",
    "\t": "\\t",
  };
  return `"${text.replace(/[\\"\r\n\t]/g, (character) => escapes[character])}"`;
}

function rebuild(
  parsed: ParsedEntity,
  frontMatter: string[],
  preambleLines: string[],
  sections: DocumentSection[],
): string {
  const lines: string[] = [];
  if (parsed.hasFrontMatter) {
    lines.push("---", ...frontMatter, "---");
  }
  lines.push(...preambleLines);
  for (const section of sections) {
    lines.push(...section.raw.split("\n"));
  }
  const output = lines.join("\n");
  return parsed.eol === "\r\n" ? output.replace(/\n/g, "\r\n") : output;
}

function trailingBlankLines(raw: string): string[] {
  const lines = raw.split("\n");
  let end = lines.length;
  while (end > 0 && lines[end - 1].trim() === "") end -= 1;
  return lines.slice(end);
}

function canonicalSectionRaw(heading: string, body: string, trailing: string[] = []): string {
  const lines = [`## ${heading}`];
  if (body) lines.push("", ...body.split("\n"));
  return [...lines, ...trailing].join("\n");
}

export function serializeEntity(
  parsed: ParsedEntity,
  schema: EntitySchema,
  values: EntityValues,
): string {
  const fallbackId = frontMatterValue(parsed, "id") || String(values.id ?? "");
  const originalValues = buildValues(parsed, schema, fallbackId);
  if (valuesSignature(originalValues) === valuesSignature(values)) return parsed.raw;

  const frontMatter = [...parsed.frontMatterRaw];

  for (const field of schema.fields) {
    if (field.derived) continue;
    const value = values[field.key];
    if (value === undefined) continue;
    const text = Array.isArray(value) ? value.join(", ") : String(value);
    const index = frontMatter.findIndex((line) => {
      const parsedLine = parseKeyLine(line);
      return parsedLine?.key === field.key;
    });

    if (index >= 0) {
      if (text.trim() === "" && field.removeWhenEmpty) {
        frontMatter.splice(index, 1);
      } else {
        const parsedLine = parseKeyLine(frontMatter[index]);
        if ((parsedLine?.value ?? "") !== text) {
          frontMatter[index] = `${field.key}: ${formatFrontMatterValue(text)}`;
        }
      }
    } else if (text.trim() !== "") {
      frontMatter.push(`${field.key}: ${formatFrontMatterValue(text)}`);
    }
  }

  const title = String(values[schema.titleKey] ?? "").trim();
  const originalTitle = String(originalValues[schema.titleKey] ?? "").trim();
  let preambleLines = [...parsed.preambleRaw];
  if (title && schema.syncTitle !== false && title !== originalTitle) {
    const lines = parsed.preamble.split(/\r?\n/);
    const heading = lines.findIndex((line) => /^#\s+/.test(line));
    if (heading >= 0) {
      lines[heading] = `# ${title}`;
    } else {
      lines.unshift(`# ${title}`, "");
    }
    preambleLines = lines;
  }

  const specByHeading = new Map(
    schema.sections.map((spec) => [spec.heading.toLowerCase(), spec]),
  );
  const sections = parsed.sections.map((section) => {
    const spec = specByHeading.get(section.heading.toLowerCase());
    if (!spec) return section;
    const nextValue = values[spec.key] ?? "";
    if (JSON.stringify(sectionValue(parsed, spec)) === JSON.stringify(nextValue)) return section;
    const body = serializeSection(spec, nextValue);
    return {
      heading: spec.heading,
      body,
      raw: canonicalSectionRaw(spec.heading, body, trailingBlankLines(section.raw)),
    };
  });
  const indexByHeading = new Map(
    sections.map((section, index) => [section.heading.toLowerCase(), index]),
  );

  for (const spec of schema.sections) {
    if (indexByHeading.has(spec.heading.toLowerCase())) continue;
    const body = serializeSection(spec, values[spec.key] ?? "");
    if (body) {
      sections.push({ heading: spec.heading, body, raw: canonicalSectionRaw(spec.heading, body) });
    }
  }

  return rebuild(parsed, frontMatter, preambleLines, sections);
}

export function createEntityContent(
  schema: EntitySchema,
  values: EntityValues,
  id: string,
  titleOverride?: string,
): string {
  const title =
    String(titleOverride ?? "").trim() ||
    String(values[schema.titleKey] ?? "").trim() ||
    id;
  const frontMatter: string[] = [
    `id: ${formatFrontMatterValue(id)}`,
    `type: ${schema.kind}`,
  ];

  for (const field of schema.fields) {
    if (field.derived || field.key === "id" || field.key === "type") continue;
    const value = values[field.key];
    const text = Array.isArray(value) ? value.join(", ") : String(value ?? "");
    if (text.trim() !== "") {
      frontMatter.push(`${field.key}: ${formatFrontMatterValue(text)}`);
    }
  }

  const chunks: string[] = [`# ${title}`];
  for (const section of schema.sections) {
    const body = serializeSection(section, values[section.key] ?? "");
    chunks.push(body ? `## ${section.heading}\n\n${body}` : `## ${section.heading}`);
  }

  return `---\n${frontMatter.join("\n")}\n---\n\n${chunks.join("\n\n")}\n`;
}

export function valuesSignature(values: EntityValues): string {
  return JSON.stringify(
    Object.keys(values)
      .sort()
      .map((key) => [key, values[key]]),
  );
}

export function slugify(value: string): string {
  const base = value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
  return base || "item";
}

export function uniqueId(base: string, used: Iterable<string>): string {
  const taken = new Set(used);
  if (!taken.has(base)) return base;
  let suffix = 2;
  while (taken.has(`${base}-${suffix}`)) suffix += 1;
  return `${base}-${suffix}`;
}

export function sceneIdFromTitle(title: string): string {
  const numbered = title.match(/^\s*(\d+)\s*\.\s*(\d+)/);
  if (numbered) return `e${numbered[1]}_${numbered[2]}`;
  return `e_${slugify(title)}`;
}
