'use strict';

// Global Search part 2 (T-139): HTML to plain text and the snippet shown under a note hit.
// Pure functions, no database.

const NAMED = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const ELLIPSIS = '…';

function decodeEntities(value) {
  return value.replace(/&(?:#(\d{1,7})|#[xX]([0-9a-fA-F]{1,6})|([a-zA-Z]+));/g, (whole, dec, hex, name) => {
    if (name) return Object.prototype.hasOwnProperty.call(NAMED, name.toLowerCase()) ? NAMED[name.toLowerCase()] : whole;
    const code = dec !== undefined ? Number.parseInt(dec, 10) : Number.parseInt(hex, 16);
    if (!Number.isInteger(code) || code <= 0 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return whole;
    return String.fromCodePoint(code);
  });
}

// A column is cut to this many characters before it is converted, so no row can cost much.
const MAX_HTML = 65536;
const MAX_TAG = 2000;
const BLOCK = new Set(['p', 'div', 'li', 'ul', 'ol', 'tr', 'td', 'th', 'table', 'thead', 'tbody', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'blockquote', 'pre', 'section', 'article', 'header', 'footer']);
const isLetter = (code) => (code >= 65 && code <= 90) || (code >= 97 && code <= 122);

// End of the tag that starts at `start` ("<"), as the index after its ">", or -1 when it is not a tag.
// Quoted attribute values may contain ">". Looks at most MAX_TAG characters ahead.
function tagEnd(html, start, limit) {
  const stop = Math.min(html.length, start + MAX_TAG, limit);
  let i = start + 1;
  while (i < stop) {
    const ch = html[i];
    if (ch === '>') return i + 1;
    if (ch === '"' || ch === "'") {
      const close = html.indexOf(ch, i + 1);
      if (close === -1 || close >= stop) return -1;
      i = close + 1;
    } else {
      i += 1;
    }
  }
  return -1;
}

// One linear pass: no regular expression is ever restarted from every "<".
// Cut a column to MAX_HTML characters. When it was cut, a lone high surrogate and an unfinished "<..." tag at the end are dropped.
function cutColumn(html) {
  const whole = String(html);
  if (whole.length <= MAX_HTML) return whole;
  let cut = whole.slice(0, MAX_HTML);
  const last = cut.charCodeAt(cut.length - 1);
  if (last >= 0xd800 && last <= 0xdbff) cut = cut.slice(0, -1);
  // An unfinished tag at the end, found with the same quote-aware scan as the converter. Only the last MAX_TAG characters matter.
  let at = cut.indexOf('<', Math.max(0, cut.length - MAX_TAG));
  while (at !== -1) {
    const after = cut.charCodeAt(at + 1);
    if (at + 1 >= cut.length || (after === 47 && at + 2 >= cut.length)) return cut.slice(0, at);
    if (isLetter(after) || (after === 47 && isLetter(cut.charCodeAt(at + 2)))) {
      const end = tagEnd(cut, at, cut.length);
      if (end === -1) return cut.slice(0, at);
      at = cut.indexOf('<', end);
    } else {
      at = cut.indexOf('<', at + 1);
    }
  }
  return cut;
}

// The text the Audit Execution page's own search sees: src/pages/AuditExecution.tsx stripHtml, that is
// value.replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' '), done in one linear pass (an unclosed "<" stays text).
// Keep the two together: a box is returned only when this text holds every typed word.
function pageText(html) {
  if (html === null || html === undefined) return '';
  const source = cutColumn(html);
  const out = [];
  let i = 0;
  while (i < source.length) {
    const lt = source.indexOf('<', i);
    if (lt === -1) { out.push(source.slice(i)); break; }
    const gt = source.indexOf('>', lt + 1);
    if (gt === -1) { out.push(source.slice(i)); break; }
    out.push(source.slice(i, lt));
    i = gt + 1;
  }
  return out.join('').replace(/&nbsp;/g, ' ');
}

function plainText(html) {
  if (html === null || html === undefined) return '';
  const source = cutColumn(html);
  const out = [];
  const closeAt = new Map(); // style/script: where the closing tag was last found
  let i = 0;
  let commentOpen = true;
  let gt = -2; // cached position of the next ">" at or after i; -1 when there is none
  while (i < source.length) {
    const lt = source.indexOf('<', i);
    if (lt === -1) { out.push(source.slice(i)); break; }
    if (lt > i) out.push(source.slice(i, lt));
    i = lt;
    if (gt !== -1 && gt < lt) gt = source.indexOf('>', lt);
    const next = source.charCodeAt(lt + 1);
    let end = -1;
    if (commentOpen && source.startsWith('<!--', lt)) {
      const close = source.indexOf('-->', lt + 4);
      if (close !== -1) { i = close + 3; continue; }
      commentOpen = false; // no "-->" anywhere after: later "<!--" are text, no new search
    } else if ((isLetter(next) || (next === 47 && isLetter(source.charCodeAt(lt + 2)))) && gt !== -1 && gt - lt <= MAX_TAG) {
      end = tagEnd(source, lt, source.length);
    }
    if (end === -1) { out.push('<'); i = lt + 1; continue; }
    const m = /^<(\/?)([a-zA-Z][a-zA-Z0-9]*)/.exec(source.slice(lt, lt + 40));
    const name = m ? m[2].toLowerCase() : '';
    if (m && !m[1] && (name === 'style' || name === 'script')) {
      let close = closeAt.get(name);
      if (close === undefined || (close !== -1 && close < end)) {
        const closer = new RegExp('</' + name, 'gi');
        closer.lastIndex = end;
        const found = closer.exec(source);
        close = found ? found.index : -1;
        closeAt.set(name, close);
      }
      if (close !== -1) {
        const closeEnd = source.indexOf('>', close);
        out.push(' ');
        i = closeEnd === -1 ? source.length : closeEnd + 1;
        continue;
      }
    }
    if (name === 'br' || (m && m[1] && BLOCK.has(name))) out.push(' ');
    i = end;
  }
  return decodeEntities(out.join('')).replace(/\s+/g, ' ').trim();
}

// Cut `text` to at most `max` characters around the first occurrence of any word (case-insensitive),
// at word boundaries where possible, with an ellipsis at each cut end. Ellipses are counted in `max`.
function snippet(text, words, max = 120) {
  const source = typeof text === 'string' ? text : '';
  if (source.length <= max) return source;
  let at = -1;
  let length = 0;
  for (const word of words || []) {
    const w = String(word);
    if (!w) continue;
    // Found on the original text: toLowerCase() can change the length (for example "İ").
    const found = new RegExp(w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i').exec(source);
    if (found && (at === -1 || found.index < at)) { at = found.index; length = found[0].length; }
  }
  const room = Math.max(1, max - 2);
  let start;
  let end;
  if (at === -1) {
    start = 0;
    end = room;
  } else {
    start = Math.max(0, at - Math.floor((room - length) / 3));
    end = start + room;
    if (end > source.length) { end = source.length; start = Math.max(0, end - room); }
    if (at + length > end) end = Math.min(source.length, at + length);
  }
  if (start > 0) {
    const space = source.indexOf(' ', start);
    if (space !== -1 && space < at) start = space + 1;
  }
  if (end < source.length) {
    const space = source.lastIndexOf(' ', end);
    const floor = at === -1 ? start : at + length;
    if (space > floor) end = space;
  }
  let out = source.slice(start, end).trim();
  if (start > 0) out = ELLIPSIS + out;
  if (end < source.length) out += ELLIPSIS;
  return out;
}

module.exports = { plainText, pageText, snippet, MAX_HTML };
