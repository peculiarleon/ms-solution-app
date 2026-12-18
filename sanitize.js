"use strict";

function esc(s) {
  return String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" }[c]));
}

const SAFE_TAGS = new Set([
  "svg","g","path","rect","circle","ellipse","line","polyline","polygon","text","tspan",
  "defs","marker","title","desc","use","symbol","clippath","lineargradient","radialgradient","stop"
]);
const SAFE_ATTR = new Set([
  "viewbox","width","height","xmlns","fill","stroke","stroke-width","stroke-linecap","stroke-linejoin",
  "stroke-dasharray","d","x","y","x1","y1","x2","y2","cx","cy","r","rx","ry","points",
  "transform","opacity","fill-opacity","stroke-opacity","font-size","font-family","text-anchor",
  "dominant-baseline","id","class","offset","stop-color","stop-opacity","gradientunits","gradienttransform",
  "marker-end","marker-start","refx","refy","markerwidth","markerheight","orient","clip-path","role","aria-label"
]);
const SAFE_HREF_TAGS = new Set(["use"]);
const NUM_RE = /^[-+0-9.,%#\sA-Za-z()]+$/;

function stripDangerousBlocks(s) {
  return String(s || "")
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, "")
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<!--([\s\S]*?)-->/g, "")
    .replace(/<\?(?:xml|xml-stylesheet)[\s\S]*?\?>/gi, "");
}

function cleanUrl(value, attr, tag) {
  const v = String(value || "").trim();
  if (!v) return null;
  if (/^javascript:/i.test(v)) return null;
  if (/^data:/i.test(v)) return null; // disallow data: (can carry scripts/remote payloads)
  if (/^https?:\/\//i.test(v)) return null; // no external refs in diagrams
  if (v.startsWith("#")) return v.replace(/[^#A-Za-z0-9_\-]/g, "");
  // allow only local fragment refs; block other schemes/paths
  if (/^[A-Za-z0-9_\-]+$/.test(v) && attr === "href" && SAFE_HREF_TAGS.has(tag)) return "#" + v;
  return null;
}

function sanitizeSvg(raw) {
  let s = stripDangerousBlocks(String(raw || "").trim());
  const m = s.match(/<svg[\s\S]*?<\/svg>/i);
  if (!m) return "";
  s = m[0];
  // remove on* handlers and inline style attributes via a coarse pass, then rebuild tags
  s = s.replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "");
  s = s.replace(/\sstyle\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "");
  // filter tags/attributes
  s = s.replace(/<\/?([A-Za-z0-9:-]+)([^>]*)>/g, (full, name, attrs) => {
    const tag = String(name || "").toLowerCase();
    const closing = full.startsWith("</");
    if (!SAFE_TAGS.has(tag)) return "";
    if (closing) return "</" + tag + ">";
    let out = "<" + tag;
    const attrRe = /([A-Za-z_:][A-Za-z0-9:_.-]*)\s*=\s*("([^"]*)"|'([^']*)'|([^\s"'>]+))/g;
    let a;
    while ((a = attrRe.exec(attrs || ""))) {
      const attr = String(a[1] || "").toLowerCase();
      const val = (a[3] != null ? a[3] : (a[4] != null ? a[4] : a[5] || ""));
      if (attr.startsWith("on")) continue;
      if (attr === "style") continue;
      if (attr === "href" || attr === "xlink:href") {
        const clean = cleanUrl(val, "href", tag);
        if (clean && SAFE_HREF_TAGS.has(tag)) out += ' href="' + esc(clean) + '"';
        continue;
      }
      if (!SAFE_ATTR.has(attr)) continue;
      if (!NUM_RE.test(val) && !/^(?:[A-Za-z0-9#(),._:%\-\s]+)$/.test(val)) continue;
      out += " " + (attr === "viewbox" ? "viewBox" : attr) + '="' + esc(val) + '"';
    }
    if (tag === "svg") {
      if (!/viewBox\s*=/.test(out)) out += ' viewBox="0 0 760 420"';
      if (!/\swidth\s*=/.test(out)) out += ' width="100%"';
      if (!/\sheight\s*=/.test(out)) out += ' height="auto"';
      if (!/xmlns\s*=/.test(out)) out += ' xmlns="http://www.w3.org/2000/svg"';
    }
    return out + ">";
  });
  // drop any remaining unknown/empty angle leftovers
  s = s.replace(/<[^>]*javascript:[^>]*>/gi, "");
  if (!/^<svg[\s\S]*<\/svg>$/i.test(s)) return "";
  if (s.length > 120000) return "";
  return s;
}

function sanitizeAiText(raw, opts) {
  // Allow plain text; strip obvious script-y tags if any leak into text.
  const o = opts || {};
  let s = String(raw == null ? "" : raw);
  if (o.stripControlChars !== false) s = s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "");
  s = s.replace(/<script[\s\S]*?<\/script>/gi, "");
  s = s.replace(/<\/?iframe[\s\S]*?>/gi, "");
  s = s.replace(/<\/?object[\s\S]*?>/gi, "");
  s = s.replace(/<\/?embed[\s\S]*?>/gi, "");
  s = s.replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "");
  return s;
}

function sanitizeLessonText(raw) {
  return sanitizeAiText(raw, { stripControlChars: false });
}

module.exports = { esc, sanitizeSvg, sanitizeAiText, sanitizeLessonText };
