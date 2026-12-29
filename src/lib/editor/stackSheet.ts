// A tolerance stack as an Excel workbook: a row for each arrow, the gap worked out from them in each
// way, and the picture. The results are formulas, so a size changed there changes them. Numbers has
// to work them out too, and it can't do math on a whole column at once ((C4:C9>0)*E4:E9): so each
// row has its own part of the gap, and the results only add those up. An .xlsx is a zip of XML
// files: these are its parts, and Rust zips and saves them (`stack_export`).

import type { Ann } from "./doc";
import { stepLabel } from "./render";
import { inOrder, signOf } from "./stack";
import { sizeIn, sum, termsOf, type Size } from "./stackGap";

/** How a cell looks, by its place in `styles`. */
const [PLAIN, TITLE, HEAD, NOMINAL, FINE, SQUARE] = [0, 1, 2, 3, 4, 5];
/** Words, a number, or a formula with its answer now (null for none yet), which is for whatever shows
 *  the file without working it out. */
type Cell = null | { say: string; look?: number } | { n: number } | { f: string; v: number | null; look: number };

const xml = (s: string) =>
  [...s]
    .filter((c) => c >= " " && c < "\ufffe")
    .join("")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
const NS = "http://schemas.openxmlformats.org";
const file = (s: string) => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n${s}`;

/** The row of the first arrow. */
const FIRST = 4;
/** What an arrow adds to the gap: its size, and how much larger and smaller it can make it. One
 *  that's taken away makes the gap larger by being smaller. Blank without its size, as a 0 there
 *  would look like an answer. */
function own(row: number, way: number, size: Size | null): Cell[] {
  const [c, d, e, f] = ["C", "D", "E", "F"].map((col) => col + row);
  const tolerance = (a: string, b: string, v: number): Cell => ({ f: `IF(${c}=0,0,IF(OR(ISBLANK(${e}),ISBLANK(${f})),"",IF(${c}>0,${a},${b})))`, v: !way ? 0 : size?.toleranced ? v : null, look: PLAIN });
  return [
    { f: `IF(${c}=0,0,IF(ISBLANK(${d}),"",${c}*${d}))`, v: !way ? 0 : size ? way * size.value : null, look: PLAIN },
    tolerance(e, f, size ? (way > 0 ? size.up : size.down) : 0),
    tolerance(f, e, size ? (way > 0 ? size.down : size.up) : 0),
  ];
}

/** The rows, and how many decimals the sizes have. Null without a gap. */
export function stackRows(anns: Ann[]): { rows: Cell[][]; digits: number } | null {
  const terms = termsOf(anns);
  if (!terms) return null;
  const { formula, lacks, loose, units } = sum(terms);
  const list = inOrder(anns).map((a) => {
    const letter = stepLabel("ABC", a.stack!);
    const term = terms.find((t) => t.letter === letter);
    // One across the others is listed, but doesn't count.
    return { mark: signOf(a) + letter, note: a.note, way: term ? (term.plus ? 1 : -1) : 0, size: sizeIn(a.text) };
  });
  const digits = Math.max(0, ...list.map((l) => l.size?.places ?? 0));
  const head = (...names: string[]): Cell[] => names.map((say) => ({ say, look: HEAD }));
  const rows: Cell[][] = [
    [{ say: "Tolerance stack", look: TITLE }],
    [],
    head("Arrow", "Description", "Direction", "Nominal", "+", "−", "Unit", "In the gap", "Gap +", "Gap −"),
    ...list.map(({ mark, note, way, size }, i): Cell[] => [
      { say: mark },
      note ? { say: note } : null,
      { n: way },
      size && { n: size.value },
      size?.toleranced ? { n: size.up } : null,
      size?.toleranced ? { n: size.down } : null,
      size?.unit ? { say: size.unit === '"' ? "in" : size.unit } : null,
      ...own(FIRST + i, way, size),
    ]),
    [],
    [{ say: `Gap = ${formula}`, look: TITLE }],
  ];
  if (!units) return { rows: [...rows, [{ say: "The sizes are in different units, so it isn't worked out." }]], digits };

  const last = FIRST + list.length - 1;
  const [sizes, larger, smaller] = ["H", "I", "J"].map((c) => `${c}${FIRST}:${c}${last}`);
  // Without every size there's no answer, here or in the app: a blank would count as 0.
  const counts = list.flatMap((l) => (l.way && l.size ? [{ ...l.size, way: l.way }] : []));
  const known = !lacks.length;
  const whole = known && !loose.length;
  const none = `COUNT(${sizes})<ROWS(${sizes})`;
  const some = `COUNT(H${FIRST}:J${last})<3*ROWS(${sizes})`;
  const value = counts.reduce((n, s) => n + s.way * s.value, 0);
  const total = (up: boolean, squared: boolean) => counts.reduce((n, s) => n + (s.way > 0 === up ? s.up : s.down) ** (squared ? 2 : 1), 0);
  rows.push(head("Method", "", "Smallest", "Nominal", "+", "−", "Largest"));
  for (const method of ["Worst case", "RSS", "RSS²"]) {
    const at = rows.length + 1;
    const [plus, minus] = [true, false].map((up) => {
      const [all, v] = [up ? larger : smaller, total(up, method !== "Worst case")];
      if (method === "Worst case") return { f: `SUM(${all})`, v };
      return method === "RSS" ? { f: `SQRT(SUMSQ(${all}))`, v: Math.sqrt(v) } : { f: `SUMSQ(${all})`, v };
    });
    const cell = (f: string, v: number, look = FINE): Cell => ({ f: `IF(${some},"",${f})`, v: whole ? v : null, look });
    const squares = method === "RSS²";
    rows.push([
      { say: method },
      null,
      squares ? null : cell(`D${at}-F${at}`, value - minus.v),
      squares ? null : { f: `IF(${none},"",SUM(${sizes}))`, v: known ? value : null, look: NOMINAL },
      cell(plus.f, plus.v, squares ? SQUARE : FINE),
      cell(minus.f, minus.v, squares ? SQUARE : FINE),
      squares ? null : cell(`D${at}+E${at}`, value + plus.v),
    ]);
  }
  return { rows, digits };
}

/** The picture under the table, at most this wide on the sheet. The file has all of it. */
const WIDE = 900;
/** Office's own unit, for a pixel. */
const EMU = 9525;
function drawing(row: number, w: number, h: number): string {
  const k = Math.min(1, WIDE / w) * EMU;
  const ext = `cx="${Math.round(w * k)}" cy="${Math.round(h * k)}"`;
  const a = `${NS}/drawingml/2006`;
  return file(
    `<xdr:wsDr xmlns:xdr="${a}/spreadsheetDrawing" xmlns:a="${a}/main"><xdr:oneCellAnchor><xdr:from><xdr:col>0</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${row}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from><xdr:ext ${ext}/>` +
      `<xdr:pic><xdr:nvPicPr><xdr:cNvPr id="2" name="Capture" descr="The capture with its tolerance stack"/><xdr:cNvPicPr><a:picLocks noChangeAspect="1"/></xdr:cNvPicPr></xdr:nvPicPr>` +
      `<xdr:blipFill><a:blip xmlns:r="${NS}/officeDocument/2006/relationships" r:embed="rId1"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill>` +
      `<xdr:spPr><a:xfrm><a:off x="0" y="0"/><a:ext ${ext}/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic><xdr:clientData/></xdr:oneCellAnchor></xdr:wsDr>`,
  );
}

function sheet(rows: Cell[][]): string {
  const cell = (c: Cell, at: string) => {
    if (!c) return "";
    if ("say" in c) return `<c r="${at}" s="${c.look ?? PLAIN}" t="inlineStr"><is><t>${xml(c.say)}</t></is></c>`;
    if ("n" in c) return `<c r="${at}"><v>${c.n}</v></c>`;
    return `<c r="${at}" s="${c.look}"${c.v === null ? ' t="str"' : ""}><f>${xml(c.f)}</f><v>${c.v === null ? "" : Number(c.v.toFixed(10))}</v></c>`;
  };
  const cols = [14, 28, 11, 11, 11, 11, 11, 11, 11, 11].map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join("");
  const body = rows.map((r, y) => `<row r="${y + 1}"${r[0] && "look" in r[0] && r[0].look === TITLE ? ' ht="21" customHeight="1"' : ""}>${r.map((c, x) => cell(c, "ABCDEFGHIJ"[x] + (y + 1))).join("")}</row>`).join("");
  return file(`<worksheet xmlns="${NS}/spreadsheetml/2006/main" xmlns:r="${NS}/officeDocument/2006/relationships"><cols>${cols}</cols><sheetData>${body}</sheetData><drawing r:id="rId1"/></worksheet>`);
}

/** As many decimals as the sizes have, and more where a root or a square needs them. */
function styles(digits: number): string {
  const least = "0." + "0".repeat(Math.max(1, digits));
  const formats = [digits ? least : "0", least + "##", least + "#".repeat(Math.max(1, digits))];
  const font = (rest: string) => `<font>${rest}<name val="Calibri"/><family val="2"/></font>`;
  const xf = (f: number, fontId = 0, border = 0) => `<xf numFmtId="${f}" fontId="${fontId}" fillId="0" borderId="${border}" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1"/>`;
  const edge = "<left/><right/><top/>";
  return file(
    `<styleSheet xmlns="${NS}/spreadsheetml/2006/main">` +
      `<numFmts count="3">${formats.map((f, i) => `<numFmt numFmtId="${164 + i}" formatCode="${f}"/>`).join("")}</numFmts>` +
      `<fonts count="3">${font('<sz val="11"/>')}${font('<b/><sz val="14"/>')}${font('<b/><sz val="11"/>')}</fonts>` +
      `<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>` +
      `<borders count="2"><border>${edge}<bottom/><diagonal/></border><border>${edge}<bottom style="thin"><color auto="1"/></bottom><diagonal/></border></borders>` +
      `<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>` +
      `<cellXfs count="6">${xf(0)}${xf(0, 1)}${xf(0, 2, 1)}${xf(164)}${xf(165)}${xf(166)}</cellXfs>` +
      `<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`,
  );
}

/** Where the picture goes in the workbook: Rust puts it there. */
export const PICTURE = "xl/media/image1.png";

/** The workbook's files, by name, but for its picture, which is this size. Null without a gap. */
export function stackBook(anns: Ann[], w: number, h: number): [name: string, content: string][] | null {
  const made = stackRows(anns);
  if (!made) return null;
  const type = "application/vnd.openxmlformats-officedocument.spreadsheetml";
  const rel = (id: number, kind: string, target: string) => `<Relationship Id="rId${id}" Type="${NS}/officeDocument/2006/relationships/${kind}" Target="${target}"/>`;
  const rels = (all: string) => file(`<Relationships xmlns="${NS}/package/2006/relationships">${all}</Relationships>`);
  return [
    [
      "[Content_Types].xml",
      file(
        `<Types xmlns="${NS}/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/>` +
          `<Override PartName="/xl/workbook.xml" ContentType="${type}.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="${type}.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="${type}.styles+xml"/><Override PartName="/xl/drawings/drawing1.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/></Types>`,
      ),
    ],
    ["_rels/.rels", rels(rel(1, "officeDocument", "xl/workbook.xml"))],
    [
      "xl/workbook.xml",
      file(`<workbook xmlns="${NS}/spreadsheetml/2006/main" xmlns:r="${NS}/officeDocument/2006/relationships"><sheets><sheet name="Tolerance stack" sheetId="1" r:id="rId1"/></sheets><calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>`),
    ],
    ["xl/_rels/workbook.xml.rels", rels(rel(1, "worksheet", "worksheets/sheet1.xml") + rel(2, "styles", "styles.xml"))],
    ["xl/worksheets/sheet1.xml", sheet(made.rows)],
    ["xl/worksheets/_rels/sheet1.xml.rels", rels(rel(1, "drawing", "../drawings/drawing1.xml"))],
    ["xl/drawings/drawing1.xml", drawing(made.rows.length + 1, w, h)],
    ["xl/drawings/_rels/drawing1.xml.rels", rels(rel(1, "image", "../media/image1.png"))],
    ["xl/styles.xml", styles(made.digits)],
  ];
}
