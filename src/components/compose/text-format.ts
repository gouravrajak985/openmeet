// Editing helpers for chat text boxes: wrap the selection in formatting marks, or insert text at the cursor.
// Each returns the new text and where the cursor (or selection) should go.

export type FormatKind = "bold" | "italic" | "strike" | "code" | "link" | "list";

export interface Edit {
  text: string;
  start: number;
  end: number;
}

const MARKS: Record<Exclude<FormatKind, "link" | "list">, string> = {
  bold: "**",
  italic: "_",
  strike: "~~",
  code: "`",
};

export function applyFormat(value: string, start: number, end: number, kind: FormatKind): Edit {
  const selected = value.slice(start, end);
  if (kind === "list") {
    // Each selected line (or the current one) becomes a "- " item.
    const lineStart = value.lastIndexOf("\n", start - 1) + 1;
    const block = value.slice(lineStart, end);
    const listed = block
      .split("\n")
      .map((line) => (line.startsWith("- ") ? line : `- ${line}`))
      .join("\n");
    const text = value.slice(0, lineStart) + listed + value.slice(end);
    return { text, start: lineStart + listed.length, end: lineStart + listed.length };
  }
  if (kind === "link") {
    const label = selected || "link text";
    const inserted = `[${label}](https://)`;
    const text = value.slice(0, start) + inserted + value.slice(end);
    // Select "https://" so the address can be typed or pasted straight away.
    const urlStart = start + label.length + 3;
    return { text, start: urlStart, end: urlStart + "https://".length };
  }
  const mark = MARKS[kind];
  const text = value.slice(0, start) + mark + selected + mark + value.slice(end);
  return selected
    ? { text, start: start + mark.length, end: end + mark.length }
    : { text, start: start + mark.length, end: start + mark.length };
}

export function insertAt(value: string, start: number, end: number, inserted: string): Edit {
  const text = value.slice(0, start) + inserted + value.slice(end);
  return { text, start: start + inserted.length, end: start + inserted.length };
}

// Starts a mention at the cursor: "@", with a space before it when it would touch a word.
export function insertMentionTrigger(value: string, start: number, end: number): Edit {
  const needsSpace = start > 0 && !/\s/.test(value[start - 1]);
  return insertAt(value, start, end, needsSpace ? " @" : "@");
}

// Keyboard shortcuts: Ctrl/Cmd+B, I, E (code), K (link), Shift+X (strike).
export function shortcutFormat(event: {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
}): FormatKind | null {
  if (!(event.ctrlKey || event.metaKey)) return null;
  const key = event.key.toLowerCase();
  if (key === "b") return "bold";
  if (key === "i") return "italic";
  if (key === "e") return "code";
  if (key === "k") return "link";
  if (key === "x" && event.shiftKey) return "strike";
  return null;
}
