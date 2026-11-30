import type { ReactNode } from "react";

type InlineToken = {
  text: string;
  strong?: boolean;
  emphasis?: boolean;
  code?: boolean;
};

function parseInline(text: string): InlineToken[] {
  const tokens: InlineToken[] = [];
  const pattern = /(\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*)/g;
  let cursor = 0;
  let match: RegExpExecArray | null;

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > cursor) {
      tokens.push({ text: text.slice(cursor, match.index) });
    }
    const value = match[0];
    if (value.startsWith("**") && value.endsWith("**") && value.length > 4) {
      tokens.push({ text: value.slice(2, -2), strong: true });
    } else if (value.startsWith("`") && value.endsWith("`") && value.length > 2) {
      tokens.push({ text: value.slice(1, -1), code: true });
    } else if (value.startsWith("*") && value.endsWith("*") && value.length > 2) {
      tokens.push({ text: value.slice(1, -1), emphasis: true });
    } else {
      tokens.push({ text: value });
    }
    cursor = pattern.lastIndex;
  }

  if (cursor < text.length) tokens.push({ text: text.slice(cursor) });
  return tokens;
}

function inlineNodes(text: string): ReactNode[] {
  return parseInline(text).map((token, index) => {
    if (token.strong) return <strong key={index}>{token.text}</strong>;
    if (token.emphasis) return <em key={index}>{token.text}</em>;
    if (token.code) return <code key={index}>{token.text}</code>;
    return token.text;
  });
}

type MarkdownTextProps = {
  text: string;
};

/**
 * Small, dependency-free Markdown reader for entity/Bible sections.
 * It intentionally supports only the subset the project writes: headings,
 * paragraphs, ordered/unordered lists, blockquotes, rules and inline emphasis.
 */
export function MarkdownText({ text }: MarkdownTextProps) {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const blocks: ReactNode[] = [];
  let index = 0;

  const pushParagraph = (paragraphLines: string[], key: number) => {
    const paragraph = paragraphLines.join("\n").trim();
    if (!paragraph) return;
    blocks.push(
      <p key={`p-${key}`} className="markdown-text__paragraph">
        {inlineNodes(paragraph)}
      </p>,
    );
  };

  while (index < lines.length) {
    const line = lines[index];
    const trimmed = line.trim();

    if (!trimmed) {
      index += 1;
      continue;
    }

    const heading = trimmed.match(/^(#{1,6})\s+(.+)$/);
    if (heading) {
      const level = heading[1].length;
      if (level <= 2) {
        blocks.push(
          <h4 key={`h-${index}`} className="markdown-text__heading">
            {inlineNodes(heading[2])}
          </h4>,
        );
      } else if (level === 3) {
        blocks.push(
          <h4 key={`h-${index}`} className="markdown-text__heading markdown-text__heading--sub">
            {inlineNodes(heading[2])}
          </h4>,
        );
      } else {
        blocks.push(
          <h5 key={`h-${index}`} className="markdown-text__heading markdown-text__heading--minor">
            {inlineNodes(heading[2])}
          </h5>,
        );
      }
      index += 1;
      continue;
    }

    if (/^(---|\*\*\*|___)\s*$/.test(trimmed)) {
      blocks.push(<hr key={`hr-${index}`} className="markdown-text__rule" />);
      index += 1;
      continue;
    }

    if (trimmed.startsWith(">")) {
      const quote: string[] = [];
      while (index < lines.length && lines[index].trim().startsWith(">")) {
        quote.push(lines[index].trim().replace(/^>\s?/, ""));
        index += 1;
      }
      blocks.push(
        <blockquote key={`q-${index}`} className="markdown-text__quote">
          {inlineNodes(quote.join("\n"))}
        </blockquote>,
      );
      continue;
    }

    const ordered = trimmed.match(/^\d+[.)]\s+(.+)$/);
    const unordered = trimmed.match(/^[-*+]\s+(.+)$/);
    if (ordered || unordered) {
      const isOrdered = Boolean(ordered);
      const items: string[] = [];
      while (index < lines.length) {
        const candidate = lines[index].trim();
        const match = isOrdered
          ? candidate.match(/^\d+[.)]\s+(.+)$/)
          : candidate.match(/^[-*+]\s+(.+)$/);
        if (!match) break;
        items.push(match[1]);
        index += 1;
      }
      const listItems = items.map((item, itemIndex) => (
        <li key={`${itemIndex}-${item}`}>{inlineNodes(item)}</li>
      ));
      if (isOrdered) {
        blocks.push(
          <ol key={`ol-${index}`} className="markdown-text__list">
            {listItems}
          </ol>,
        );
      } else {
        blocks.push(
          <ul key={`ul-${index}`} className="markdown-text__list">
            {listItems}
          </ul>,
        );
      }
      continue;
    }

    const paragraph: string[] = [line];
    index += 1;
    while (index < lines.length) {
      const candidate = lines[index];
      const candidateTrimmed = candidate.trim();
      if (
        !candidateTrimmed ||
        /^#{1,6}\s+/.test(candidateTrimmed) ||
        /^(---|\*\*\*|___)\s*$/.test(candidateTrimmed) ||
        candidateTrimmed.startsWith(">") ||
        /^\d+[.)]\s+/.test(candidateTrimmed) ||
        /^[-*+]\s+/.test(candidateTrimmed)
      ) {
        break;
      }
      paragraph.push(candidate);
      index += 1;
    }
    pushParagraph(paragraph, index);
  }

  if (blocks.length === 0) {
    return <p className="entity-read__empty">—</p>;
  }

  return <div className="markdown-text">{blocks}</div>;
}
