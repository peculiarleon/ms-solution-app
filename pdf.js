/* Small dependency-free PDF writer for research notes. It produces a
   printable, multi-page text document with the standard Helvetica fonts. */
"use strict";

const PAGE_WIDTH = 595;
const PAGE_HEIGHT = 842;
const LEFT = 52;
const TOP = 790;
const BOTTOM = 54;
const BODY_WIDTH = 92;
const TITLE_WIDTH = 58;

function ascii(value) {
  return String(value == null ? "" : value)
    .replace(/[\u2018\u2019\u201A\u201B]/g, "'")
    .replace(/[\u201C\u201D\u201E\u201F]/g, '"')
    .replace(/[\u2013\u2014\u2015]/g, "-")
    .replace(/\u2026/g, "...")
    .replace(/\u00b7/g, "-")
    .replace(/\u2022/g, "-")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\t/g, "    ")
    .replace(/\r/g, "")
    .replace(/[^\x20-\x7e\n]/g, "?");
}

function mathText(s) {
  let t = String(s || "");
  const frac = () => {
    let prev;
    do {
      prev = t;
      t = t.replace(/\\frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, "($1)/($2)");
    } while (t !== prev);
  };
  frac();
  t = t
    .replace(/\\sqrt\s*\{([^{}]*)\}/g, "sqrt($1)")
    .replace(/\\left|\\right/g, "")
    .replace(/\\cdot|\\times/g, " x ")
    .replace(/\\div/g, " / ")
    .replace(/\\pm/g, "+/-")
    .replace(/\\leq|\\le/g, "<=")
    .replace(/\\geq|\\ge/g, ">=")
    .replace(/\\neq|\\ne/g, "!=")
    .replace(/\\approx/g, "~=")
    .replace(/\\dots|\\ldots|\\cdots/g, "...")
    .replace(/\\rightarrow|\\to/g, "->")
    .replace(/\\langle/g, "<")
    .replace(/\\rangle/g, ">")
    .replace(/\\pi/g, "pi")
    .replace(/\\theta/g, "theta")
    .replace(/\\alpha/g, "alpha")
    .replace(/\\beta/g, "beta")
    .replace(/\\gamma/g, "gamma")
    .replace(/\\Delta/g, "Delta")
    .replace(/\\sum/g, "sum")
    .replace(/\\infty/g, "infinity")
    .replace(/\\text\s*\{([^{}]*)\}/g, "$1")
    .replace(/\\mathrm\s*\{([^{}]*)\}/g, "$1")
    .replace(/\^\{([^{}]*)\}/g, "^($1)")
    .replace(/_\{([^{}]*)\}/g, "_($1)")
    .replace(/\\([%$#&_{}])/g, "$1")
    .replace(/\\([a-zA-Z]+)/g, "$1")
    .replace(/[{}]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return t;
}

function plain(value) {
  let s = ascii(value)
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/^\s*#{1,6}\s*/gm, "");
  s = s.replace(/\$\$([\s\S]+?)\$\$/g, (_, m) => "\n" + mathText(m) + "\n");
  s = s.replace(/\$([^$\n]+?)\$/g, (_, m) => mathText(m));
  s = s
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/__([^_]+)__/g, "$1")
    .replace(/\*([^*\n]+)\*/g, "$1")
    .replace(/_([^_\n]+)_/g, "$1")
    .replace(/~~([^~]+)~~/g, "$1")
    .replace(/^\s*[-+]\s+/gm, "- ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return s;
}

function wrap(text, width) {
  const words = String(text || "").split(/\s+/).filter(Boolean);
  const lines = [];
  let line = "";
  for (const word of words) {
    if (word.length > width) {
      if (line) { lines.push(line); line = ""; }
      let rest = word;
      while (rest.length > width) {
        lines.push(rest.slice(0, width));
        rest = rest.slice(width);
      }
      line = rest;
      continue;
    }
    if (!line) line = word;
    else if (line.length + 1 + word.length <= width) line += " " + word;
    else { lines.push(line); line = word; }
  }
  if (line) lines.push(line);
  return lines;
}

function addWrapped(out, text, opts) {
  const lines = wrap(text, opts.width || BODY_WIDTH);
  if (!lines.length) {
    out.push({ text: "", size: opts.size || 11, bold: !!opts.bold, gap: opts.gap || 8 });
    return;
  }
  lines.forEach((line, index) => {
    out.push({
      text: line,
      size: opts.size || 11,
      bold: !!opts.bold,
      gap: index === 0 ? (opts.gap || 5) : 4
    });
  });
}

function noteLines(note) {
  const out = [];
  addWrapped(out, note.title || "Research note", { size: 18, bold: true, width: TITLE_WIDTH, gap: 8 });
  const meta = [note.subject, note.author ? "Shared by " + note.author : "", note.created ? new Date(note.created).toISOString().slice(0, 10) : ""].filter(Boolean).join("  |  ");
  if (meta) addWrapped(out, meta, { size: 10, width: BODY_WIDTH, gap: 12 });
  out.push({ text: "", size: 10, gap: 8 });

  const paragraphs = plain(note.body || "").split("\n");
  for (const paragraph of paragraphs) {
    if (!paragraph.trim()) {
      out.push({ text: "", size: 10, gap: 8 });
      continue;
    }
    addWrapped(out, paragraph, { size: 11, width: BODY_WIDTH, gap: 5 });
  }

  out.push({ text: "", size: 10, gap: 12 });
  addWrapped(out, "Shared on Favour Solutions - ATGSS2026", { size: 9, width: BODY_WIDTH, gap: 4 });
  return out;
}

function paginate(lines) {
  const pages = [];
  let page = [], y = TOP;
  for (const line of lines) {
    const height = line.size + (line.gap || 5);
    if (page.length && y - height < BOTTOM) {
      pages.push(page);
      page = [];
      y = TOP;
    }
    page.push(Object.assign({}, line, { y: y }));
    y -= height;
  }
  if (page.length) pages.push(page);
  return pages.length ? pages : [[{ text: "", size: 11, y: TOP }]];
}

function escapePdf(text) {
  return String(text || "").replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
}

function contentFor(page) {
  return page.map(line => {
    if (!line.text) return "";
    return "BT\n/" + (line.bold ? "F2" : "F1") + " " + line.size + " Tf\n1 0 0 1 " +
      LEFT + " " + line.y + " Tm\n(" + escapePdf(line.text) + ") Tj\nET\n";
  }).join("");
}

function create(note) {
  const pages = paginate(noteLines(note || {}));
  const pageCount = pages.length;
  const font1 = 3 + pageCount * 2;
  const font2 = font1 + 1;
  const objects = [];

  objects[0] = "<< /Type /Catalog /Pages 2 0 R >>";
  objects[1] = "<< /Type /Pages /Kids [" + pages.map((_, index) => (3 + index * 2) + " 0 R").join(" ") +
    "] /Count " + pageCount + " >>";

  pages.forEach((page, index) => {
    const pageId = 3 + index * 2;
    const contentId = pageId + 1;
    const content = contentFor(page);
    objects[pageId - 1] = "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 " + PAGE_WIDTH + " " + PAGE_HEIGHT +
      "] /Resources << /Font << /F1 " + font1 + " 0 R /F2 " + font2 + " 0 R >> >> /Contents " + contentId + " 0 R >>";
    objects[contentId - 1] = "<< /Length " + Buffer.byteLength(content, "ascii") + " >>\nstream\n" + content + "endstream";
  });

  objects[font1 - 1] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>";
  objects[font2 - 1] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>";

  let pdf = "%PDF-1.4\n";
  const offsets = [0];
  objects.forEach((object, index) => {
    offsets[index + 1] = Buffer.byteLength(pdf, "ascii");
    pdf += (index + 1) + " 0 obj\n" + object + "\nendobj\n";
  });
  const xref = Buffer.byteLength(pdf, "ascii");
  pdf += "xref\n0 " + (objects.length + 1) + "\n0000000000 65535 f \n";
  for (let i = 1; i < offsets.length; i++) {
    pdf += String(offsets[i]).padStart(10, "0") + " 00000 n \n";
  }
  pdf += "trailer\n<< /Size " + (objects.length + 1) + " /Root 1 0 R >>\nstartxref\n" + xref + "\n%%EOF\n";
  return Buffer.from(pdf, "ascii");
}

function filename(title) {
  const name = String(title || "research-note").replace(/[^\w\- ]+/g, "").trim().replace(/\s+/g, "-").slice(0, 60);
  return (name || "research-note") + ".pdf";
}

module.exports = { create, filename, plain };
