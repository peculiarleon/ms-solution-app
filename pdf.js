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
  let t = String(s || "").replace(/\r/g, "").trim();
  if (!t) return "";
  // Normalise common delimiters that sometimes leak into stored notes.
  t = t.replace(/^\\\[|\\\]$/g, "").replace(/^\\\(|\\\)$/g, "").trim();

  const frac = () => {
    let prev;
    do {
      prev = t;
      t = t.replace(/\\frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, function (_, a, b) {
        a = String(a).trim(); b = String(b).trim();
        const simple = (x) => /^[A-Za-z0-9]+$/.test(x);
        if (simple(a) && simple(b)) return a + "/" + b;
        return "(" + a + ")/(" + b + ")";
      });
    } while (t !== prev);
    // Handle broken/unclosed \frac{...}{... (missing closing brace) from truncated notes.
    t = t.replace(/\\frac\s*\{([^{}]*)\}\s*\{([^{}\n]*)$/g, function (_, a, b) {
      a = String(a).trim(); b = String(b).trim();
      const simple = (x) => /^[A-Za-z0-9]+$/.test(x);
      if (simple(a) && simple(b)) return a + "/" + b;
      return "(" + a + ")/(" + b + ")";
    });
    t = t.replace(/\\frac\s*\{([^{}\n]*)$/g, function (_, a) { return "(" + String(a).trim() + ")/("; });
    t = t.replace(/\\frac\b/g, "");
  };
  frac();

  // Roots, powers, subscripts (brace and bare forms) before generic command stripping.
  t = t
    .replace(/\\sqrt\s*\[([^\]]+)\]\s*\{([^{}]*)\}/g, "root($1,$2)")
    .replace(/\\sqrt\s*\{([^{}]*)\}/g, "sqrt($1)")
    .replace(/\^\{([^{}]*)\}/g, function (_, p) { p = String(p).trim(); return /^[A-Za-z0-9]+$/.test(p) ? "^" + p : "^(" + p + ")"; })
    .replace(/_\{([^{}]*)\}/g, function (_, p) { p = String(p).trim(); return /^[A-Za-z0-9]+$/.test(p) ? "_" + p : "_(" + p + ")"; })
    .replace(/\^([A-Za-z0-9])/g, "^$1")
    .replace(/_([A-Za-z0-9])/g, "_$1");

  t = t
    .replace(/\\left|\\right/g, "")
    .replace(/\\cdot|\\times/g, " * ")
    .replace(/\\div/g, " / ")
    .replace(/\\pm/g, "+/-")
    .replace(/\\mp/g, "-/+")
    .replace(/\\leq|\\le\b/g, "<=")
    .replace(/\\geq|\\ge\b/g, ">=")
    .replace(/\\neq|\\ne\b/g, "!=")
    .replace(/\\approx/g, "~=")
    .replace(/\\equiv/g, "===")
    .replace(/\\dots|\\ldots|\\cdots/g, "...")
    .replace(/\\rightarrow|\\to\b/g, "->")
    .replace(/\\leftarrow/g, "<-")
    .replace(/\\leftrightarrow/g, "<->")
    .replace(/\\implies/g, "=>")
    .replace(/\\therefore/g, "therefore")
    .replace(/\\because/g, "because")
    .replace(/\\angle/g, "angle ")
    .replace(/\\degree/g, " degrees")
    .replace(/\\circ/g, " degrees")
    .replace(/\\langle/g, "<")
    .replace(/\\rangle/g, ">")
    .replace(/\\pi\b/g, "pi")
    .replace(/\\theta\b/g, "theta")
    .replace(/\\alpha\b/g, "alpha")
    .replace(/\\beta\b/g, "beta")
    .replace(/\\gamma\b/g, "gamma")
    .replace(/\\mu\b/g, "mu")
    .replace(/\\lambda\b/g, "lambda")
    .replace(/\\Delta\b/g, "Delta")
    .replace(/\\delta\b/g, "delta")
    .replace(/\\sum\b/g, "sum")
    .replace(/\\prod\b/g, "product")
    .replace(/\\infty\b/g, "infinity")
    .replace(/\\sin\b/g, "sin")
    .replace(/\\cos\b/g, "cos")
    .replace(/\\tan\b/g, "tan")
    .replace(/\\log\b/g, "log")
    .replace(/\\ln\b/g, "ln")
    .replace(/\\text\s*\{([^{}]*)\}/g, "$1")
    .replace(/\\mathrm\s*\{([^{}]*)\}/g, "$1")
    .replace(/\\operatorname\s*\{([^{}]*)\}/g, "$1")
    .replace(/\\mathbf\s*\{([^{}]*)\}/g, "$1")
    .replace(/\\mathit\s*\{([^{}]*)\}/g, "$1")
    .replace(/\\boxed\s*\{([^{}]*)\}/g, "$1")
    .replace(/\\([%$#&_{}])/g, "$1")
    .replace(/\\[,;:!]/g, " ")
    .replace(/\\\\/g, "\n")
    .replace(/\\([a-zA-Z]+)/g, "$1")
    .replace(/[{}]/g, "")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
  return t;
}

function plain(value) {
  let s = ascii(value).replace(/\r/g, "");
  // Protect math before stripping markdown markers so subscripts like x_{1} survive.
  const M = [];
  const keep = (m) => { M.push(m); return "\u0000M" + (M.length - 1) + "\u0000"; };
  const looksMath = (m) => /[\\^_={}<>0-9+*/=]/.test(m);
  s = s.replace(/```([\s\S]*?)```/g, (_, code) => keep("\n" + String(code || "").trim() + "\n"));
  s = s.replace(/\$\$([\s\S]+?)\$\$/g, (_, m) => keep("\n" + mathText(m) + "\n"));
  s = s.replace(/\\\[([\s\S]+?)\\\]/g, (_, m) => keep("\n" + mathText(m) + "\n"));
  s = s.replace(/\\\(([\s\S]+?)\\\)/g, (_, m) => keep(mathText(m)));
  s = s.replace(/\$([^$\n]+?)\$/g, function (match, m) {
    // Avoid swallowing prose when delimiters are unbalanced/malformed.
    const hasMath = looksMath(m);
    const words = (m.match(/[A-Za-z]{2,}/g) || []);
    if (!hasMath && words.length > 0) return match; // prose or malformed like "m), and "
    if (hasMath && words.length >= 3 && !/\\[a-zA-Z]/.test(m)) return match; // likely prose containing numbers
    return keep(mathText(m));
  });

  s = s
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]+)\]\(([^)]*)\)/g, "$1")
    .replace(/^\s*#{1,6}\s+/gm, "")
    .replace(/^\s*>\s?/gm, "")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/__([^_]+)__/g, "$1")
    .replace(/~~([^~]+)~~/g, "$1")
    .replace(/^\s*[-*+]\s+/gm, "- ")
    .replace(/^\s*\d+[.)]\s+/gm, function (m) { return m.trim() + " "; })
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  // Restore math. Any unclosed $...$ left behind is rendered as plain math text, not a broken delimiter.
  s = s.replace(/\u0000M(\d+)\u0000/g, function (_, i) { return M[+i] || ""; });
  s = s.replace(/\$\$([\s\S]*?)$/g, function (_, m) { return m.trim() ? "\n" + mathText(m) : ""; });
  s = s.replace(/\$([^$\n]*)$/g, function (_, m) { return m.trim() ? mathText(m) : ""; });
  // Clean leftover stray dollar signs from malformed/truncated math.
  s = s.replace(/\$(?=[A-Za-z0-9(\\])/g, "").replace(/([A-Za-z0-9)\}])\$(?!\$)/g, "$1");
  // Convert residual LaTeX-like subscripts/superscripts that survived malformed delimiters.
  s = s.replace(/([A-Za-z0-9\)])_\{([^{}\n]+)\}/g, function(_, a, p){ p=p.trim(); return /^[A-Za-z0-9]+$/.test(p)? a+"_"+p : a+"_("+p+")"; });
  s = s.replace(/([A-Za-z0-9\)])\^\{([^{}\n]+)\}/g, function(_, a, p){ p=p.trim(); return /^[A-Za-z0-9]+$/.test(p)? a+"^"+p : a+"^("+p+")"; });
  s = s.replace(/[{}]/g, "");
  // Tidy math punctuation spacing left by conversions (e.g. "m), andx_1").
  s = s.replace(/([A-Za-z0-9\)])([,;:])(?=[A-Za-z0-9(\\])/g, "$1$2 ");
  s = s.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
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
