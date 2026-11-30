export type FrontMatter = Record<string, string>;

export type ParsedMarkdown = {
  data: FrontMatter;
  body: string;
  hasFrontMatter: boolean;
};

const FRONT_MATTER = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/;

/**
 * A deliberately small front-matter reader: flat `key: value` pairs only.
 * The format spec keeps front-matter flat, so no YAML dependency is needed.
 */
export function parseFrontMatter(markdown: string): ParsedMarkdown {
  const match = markdown.match(FRONT_MATTER);
  if (!match) {
    return { data: {}, body: markdown, hasFrontMatter: false };
  }

  const data: FrontMatter = {};
  for (const line of match[1].split(/\r?\n/)) {
    const pair = line.match(/^([A-Za-z0-9_-]+):\s*(.*)$/);
    if (!pair) continue;
    data[pair[1]] = pair[2].replace(/^["']|["']$/g, "").trim();
  }

  return { data, body: markdown.slice(match[0].length), hasFrontMatter: true };
}

export function firstHeading(markdown: string): string | null {
  const heading = markdown.match(/^#\s+(.+)$/m);
  return heading ? heading[1].trim() : null;
}

export function documentTitle(markdown: string, fallback: string): string {
  const { data, body } = parseFrontMatter(markdown);
  return data.title || firstHeading(body) || fallback;
}

export function documentId(markdown: string, fallback: string): string {
  const { data } = parseFrontMatter(markdown);
  return data.id || fallback;
}
