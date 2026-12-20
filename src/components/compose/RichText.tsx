import type { ReactNode } from "react";

// Chat text as React elements (never as HTML): **bold**, _italic_, ~~strike~~, `code`, [links](https://…),
// bare https:// links, "- " lists and highlighted @mentions of the given names.

const SAFE_URL = /^https?:\/\//i;
// One pattern for every inline mark; the first group that matches decides what it is.
const INLINE =
  /(`[^`\n]+`)|(\*\*[^*\n]+\*\*)|(~~[^~\n]+~~)|(\b_[^_\n]+_\b)|(\[[^\]\n]+\]\(https?:\/\/[^\s)]+\))|(https?:\/\/[^\s<]+[^\s<.,;:!?)\]'"])/g;

function mentionPattern(names: string[]): RegExp | null {
  const escaped = names
    .filter(Boolean)
    .sort((a, b) => b.length - a.length)
    .map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  return escaped.length ? new RegExp(`(@(?:${escaped.join("|")}))`, "g") : null;
}

function withMentions(
  text: string,
  mention: RegExp | null,
  key: string,
  mentionClass: string,
): ReactNode[] {
  if (!mention) return [text];
  return text.split(mention).map((piece, i) =>
    i % 2 === 1 ? (
      <span key={`${key}m${i}`} className={mentionClass}>
        {piece}
      </span>
    ) : (
      piece
    ),
  );
}

function inline(
  text: string,
  mention: RegExp | null,
  key: string,
  classes: RichTextClasses,
): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;
  let match: RegExpExecArray | null;
  // A fresh copy per call: bold, italic and strike render their inside with this same function, and a
  // shared global pattern would have its position reset by that inner call (looping forever).
  const pattern = new RegExp(INLINE.source, "g");
  while ((match = pattern.exec(text))) {
    if (match.index > last)
      out.push(
        ...withMentions(text.slice(last, match.index), mention, `${key}t${last}`, classes.mention),
      );
    const [whole, code, bold, strike, italic, link, url] = match;
    const k = `${key}i${match.index}`;
    if (code)
      out.push(
        <code key={k} className={classes.code}>
          {code.slice(1, -1)}
        </code>,
      );
    else if (bold)
      out.push(<strong key={k}>{inline(bold.slice(2, -2), mention, k, classes)}</strong>);
    else if (strike) out.push(<s key={k}>{inline(strike.slice(2, -2), mention, k, classes)}</s>);
    else if (italic) out.push(<em key={k}>{inline(italic.slice(1, -1), mention, k, classes)}</em>);
    else if (link) {
      const split = link.indexOf("](");
      const href = link.slice(split + 2, -1);
      out.push(
        SAFE_URL.test(href) ? (
          <a key={k} href={href} target="_blank" rel="noopener noreferrer" className={classes.link}>
            {link.slice(1, split)}
          </a>
        ) : (
          whole
        ),
      );
    } else if (url) {
      out.push(
        <a key={k} href={url} target="_blank" rel="noopener noreferrer" className={classes.link}>
          {url}
        </a>,
      );
    }
    last = match.index + whole.length;
  }
  if (last < text.length)
    out.push(...withMentions(text.slice(last), mention, `${key}t${last}`, classes.mention));
  return out;
}

export interface RichTextClasses {
  mention: string;
  code: string;
  link: string;
  list: string;
}

export default function RichText({
  text,
  mentionNames = [],
  classes,
}: {
  text: string;
  mentionNames?: string[];
  classes: RichTextClasses;
}) {
  const mention = mentionPattern(mentionNames);
  // Runs of "- " lines become a list; other lines keep their line breaks.
  const blocks: ReactNode[] = [];
  const lines = text.split("\n");
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].startsWith("- ")) {
      const items: string[] = [];
      while (i < lines.length && lines[i].startsWith("- ")) items.push(lines[i++].slice(2));
      i--;
      blocks.push(
        <ul key={`l${i}`} className={classes.list}>
          {items.map((item, j) => (
            <li key={j}>{inline(item, mention, `l${i}-${j}`, classes)}</li>
          ))}
        </ul>,
      );
    } else {
      blocks.push(
        <span key={`p${i}`}>
          {inline(lines[i], mention, `p${i}`, classes)}
          {i < lines.length - 1 && !lines[i + 1]?.startsWith("- ") ? "\n" : ""}
        </span>,
      );
    }
  }
  return <>{blocks}</>;
}
