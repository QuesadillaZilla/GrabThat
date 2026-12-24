// Release notes from GitHub, cut down to what the What's New window shows: headings, points and
// plain lines, with bold kept. It only ever makes text, never HTML.

export type Piece = { text: string; bold: boolean };
export type Line = { kind: "heading" | "point" | "text"; pieces: Piece[] };

function pieces(s: string): Piece[] {
  const plain = s.replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/`/g, "");
  return plain
    .split(/\*\*(.+?)\*\*/)
    .map((text, i) => ({ text, bold: i % 2 === 1 }))
    .filter((p) => p.text);
}

/** The notes line by line, without the parts on installing, which the download page has. */
export function releaseNotes(markdown: string): Line[] {
  const lines: Line[] = [];
  let skipping = false;
  for (const raw of markdown.split(/\r?\n/)) {
    const s = raw.trim();
    const heading = s.match(/^#{1,6}\s+(.*)$/);
    if (heading) skipping = /install|download/i.test(heading[1]);
    if (!s || skipping) continue;
    const point = s.match(/^[-*+]\s+(.*)$/);
    if (heading) lines.push({ kind: "heading", pieces: pieces(heading[1]) });
    else if (point) lines.push({ kind: "point", pieces: pieces(point[1]) });
    else lines.push({ kind: "text", pieces: pieces(s) });
  }
  return lines;
}
