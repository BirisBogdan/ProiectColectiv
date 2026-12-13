// Reads docs/privacy-policy.md for the /privacy page (TODO-65), so the text people accept is the
// file in the repo and there is no second copy to forget. Only the Markdown that file uses:
// headings, paragraphs, "-" lists, tables, **bold** and `code`. Blockquotes are notes for the
// team, not for students, and are left out.

export type PolicyBlock =
  | { type: "title" | "heading" | "paragraph"; text: string }
  | { type: "list"; items: string[] }
  | { type: "table"; head: string[]; rows: string[][] };

export interface Policy {
  version: string;
  blocks: PolicyBlock[];
}

const cells = (line: string) =>
  line
    .trim()
    .replace(/^\||\|$/g, "")
    .split("|")
    .map((cell) => cell.trim());

export function parsePolicy(markdown: string): Policy {
  const blocks: PolicyBlock[] = [];
  let version: string | null = null;

  for (const chunk of markdown.split(/\n\s*\n/)) {
    const text = chunk.trim();
    if (!text || text.startsWith(">")) continue;
    const lines = text.split("\n");
    // "**Versiunea: 2026-12** (...)": the rest of the line is for the team too.
    const stated = /^\*\*Versiunea: ([^*]+)\*\*/.exec(text);
    if (stated) version = stated[1].trim();
    else if (text.startsWith("# ")) blocks.push({ type: "title", text: text.slice(2) });
    else if (text.startsWith("## ")) blocks.push({ type: "heading", text: text.slice(3) });
    else if (text.startsWith("|")) {
      const [head, , ...rows] = lines.map(cells);
      blocks.push({ type: "table", head, rows });
    } else if (text.startsWith("- ")) {
      blocks.push({ type: "list", items: lines.map((line) => line.replace(/^- /, "")) });
    } else {
      // A paragraph directly followed by a list, without an empty line between them.
      const firstItem = lines.findIndex((line) => line.startsWith("- "));
      const end = firstItem === -1 ? lines.length : firstItem;
      blocks.push({ type: "paragraph", text: lines.slice(0, end).join(" ") });
      if (firstItem !== -1) {
        blocks.push({
          type: "list",
          items: lines.slice(firstItem).map((line) => line.replace(/^- /, "")),
        });
      }
    }
  }
  if (!version) throw new Error("docs/privacy-policy.md does not state its version");
  return { version, blocks };
}

/** Splits "a **b** `c`" into plain, bold and code parts. */
export function inlineParts(text: string): { kind: "text" | "bold" | "code"; text: string }[] {
  return text
    .split(/(\*\*[^*]+\*\*|`[^`]+`)/)
    .filter(Boolean)
    .map((part) => {
      if (part.startsWith("**")) return { kind: "bold", text: part.slice(2, -2) };
      if (part.startsWith("`")) return { kind: "code", text: part.slice(1, -1) };
      return { kind: "text", text: part };
    });
}
