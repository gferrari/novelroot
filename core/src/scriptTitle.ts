const HEADING_LINE = /^#[ \t]+([^\r\n]*)/gm;

function newlineOf(content: string): string {
  return content.match(/\r\n|\n|\r/)?.[0] ?? "\n";
}

function frontMatterEnd(content: string): number {
  const firstEnd = content.indexOf("\n");
  if (firstEnd < 0 || content.slice(0, firstEnd).replace(/\r$/, "").trim() !== "---") {
    return 0;
  }
  let offset = firstEnd + 1;
  while (offset <= content.length) {
    const next = content.indexOf("\n", offset);
    const end = next < 0 ? content.length : next;
    const line = content.slice(offset, end).replace(/\r$/, "").trim();
    if (line === "---") return next < 0 ? end : next + 1;
    if (next < 0) break;
    offset = next + 1;
  }
  return 0;
}

export function firstHeading(content: string): string | null {
  HEADING_LINE.lastIndex = frontMatterEnd(content);
  const match = HEADING_LINE.exec(content);
  return match?.[1].trim() ?? null;
}

export function headingText(title: string): string {
  return title.replace(/[\r\n]+/g, " ").trim();
}

/** Replaces only the first H1, or inserts one after front-matter when absent. */
export function replaceFirstHeading(content: string, title: string): string {
  const heading = headingText(title);
  HEADING_LINE.lastIndex = frontMatterEnd(content);
  const match = HEADING_LINE.exec(content);
  if (match) {
    return `${content.slice(0, match.index)}# ${heading}${content.slice(match.index + match[0].length)}`;
  }

  const newline = newlineOf(content);
  const offset = frontMatterEnd(content);
  const prefix = content.slice(0, offset);
  const body = content.slice(offset);
  const separator = body.startsWith("\n") || body.startsWith("\r") ? newline : `${newline}${newline}`;
  return `${prefix}# ${heading}${separator}${body}`;
}

export function guardScriptHeadingChange(
  current: string,
  next: string,
  authoritativeTitle: string,
): { content: string; blocked: boolean } {
  const expected = headingText(authoritativeTitle);
  const before = firstHeading(current);
  const after = firstHeading(next);
  if (after === expected || before === after) return { content: next, blocked: false };
  return { content: replaceFirstHeading(next, expected), blocked: true };
}

export function scenePathForScript(path: string | null): string | null {
  if (!path || !/[\\/]script[\\/][^\\/]+\.md$/i.test(path)) return null;
  return path.replace(/([\\/])script([\\/])/i, "$1structure$2");
}
