'use strict';

// plainText is called as textTools.plainText so a test can count the calls.
const textTools = require('./global-search-text.cjs');

const { snippet } = textTools;

// Global Search (T-139, F-035), main process. Read-only: fixed SQL with bound "?" values, the
// user's text is only ever a bound value. Only db.prepare(sql).all(...params) / .get(...params)
// with positional parameters are used, so it runs on better-sqlite3 and on node:sqlite.
// Rules: docs/project/GLOBAL_SEARCH.md sections 3, 4 and 6.

const LIMIT = 8;
const MIN_LENGTH = 2;
const MAX_TEXT = 100;
// Permanent File documents are filtered after the query (restricted ones), so they are read in pages.
const PF_PAGE = 50;
// Typed content stored as HTML is read in pages and matched as plain text; at most this many rows per source and search.
const NOTE_SCAN_CAP = 1000;
// Plain text of HTML rows already converted, keyed by source and row id and valid while the row's
// updated_at (created_at when there is none) is unchanged. Text only; every query still applies the access clause,
// and the cache is consulted only for rows that query returned for this caller. Cleared when it grows past the bound.
const TEXT_CACHE_MAX = 5000;
const TEXT_CACHE_MAX_CHARS = 20000000;
// One cache per database object, so ids of another database file can never meet.
let textCaches = new WeakMap();
// The cache is also bounded by the characters it holds (all texts together).
let textCacheChars = TEXT_CACHE_MAX_CHARS;
function cachedPlain(db, source, id, stamp, parts, withPage) {
  if (!textCaches.has(db)) textCaches.set(db, { map: new Map(), chars: 0 });
  const state = textCaches.get(db);
  const textCache = state.map;
  const key = `${source}:${id}`;
  const hit = stamp ? textCache.get(key) : undefined;
  if (hit && hit.stamp === stamp && (hit.page || !withPage)) return hit;
  const plain = parts.map((part) => textTools.plainText(part));
  const page = withPage ? parts.map((part) => textTools.pageText(part).toLowerCase()) : null;
  if (stamp) {
    const size = plain.reduce((n, p) => n + p.length, 0) + (page ? page.reduce((n, p) => n + p.length, 0) : 0);
    if (textCache.size >= TEXT_CACHE_MAX || state.chars + size > textCacheChars) { textCache.clear(); state.chars = 0; }
    if (hit) state.chars -= hit.size;
    textCache.set(key, { stamp, plain, page, size });
    state.chars += size;
  }
  return { plain, page };
}

// Mirrors src/lib/taxAuditForm26Year.ts (chooseTaxAuditForm / parseEngagementYear, FORM26_FIRST_TAX_YEAR_START):
// keep the two together. A financial year of 2026-27 or later gets Form No. 26; an earlier or not understood one Form 3CD.
const FORM26_FIRST_TAX_YEAR_START = 2026;
const YEAR_PATTERN = /^(?:FY\s*)?(\d{4})[-–](\d{2}|\d{4})$/i;
const FORM26_VERSION = 'ITA_2025_FORM_26_RULE_47_NOTIF_22_2026';
const FORM3CD_VERSION = 'ITA_TAX_AUDIT_AY_2025_26_RULE_6G_NOTIF_23_2025';
function engagementYearStart(financialYear) {
  if (typeof financialYear !== 'string') return null;
  const match = YEAR_PATTERN.exec(financialYear.trim());
  if (!match) return null;
  const startYear = Number(match[1]);
  const endYear = startYear + 1;
  const endExpected = match[2].length === 2 ? endYear % 100 : endYear;
  return Number(match[2]) === endExpected ? startYear : null;
}
function taxRowOpensOnScreen(row) {
  const start = engagementYearStart(row.financial_year);
  const isForm26Key = typeof row.clause_key === 'string' && row.clause_key.startsWith('f26_');
  if (start !== null && start >= FORM26_FIRST_TAX_YEAR_START) return row.audit_version === FORM26_VERSION && isForm26Key;
  return row.audit_version === FORM3CD_VERSION && !isForm26Key;
}
// How a working paper box and a tax audit clause are named on screen; also used by electron/evidence-links.cjs.
const boxPlaceName = (sectionName, header) => `${sectionName} · ${header}`;
const clausePlaceName = (clauseNo) => `Clause ${clauseNo}`;
const NOTE_PAGE = 200;
const SNIPPET_MAX = 120;

const EMPTY = () => ({ files: [], filesMore: false, assignments: [], assignmentsMore: false, notes: [], notesMore: false });

function parseText(text) {
  const clean = (typeof text === 'string' ? text : '').trim().toLowerCase().slice(0, MAX_TEXT).trim();
  if (clean.length < MIN_LENGTH) return null;
  const words = clean.split(/\s+/);
  return { whole: clean, words };
}

const escapeLike = (value) => value.replace(/[\\%_]/g, (char) => `\\${char}`);

// "every word is contained in <expression>"; returns the SQL and its parameters.
function wordsClause(expression, words) {
  return {
    sql: words.map(() => `LOWER(${expression}) LIKE ? ESCAPE '\\'`).join(' AND '),
    params: words.map((word) => `%${escapeLike(word)}%`),
  };
}

// 0 when the name starts with the whole typed text, 1 otherwise.
function rankClause(expression, whole) {
  return { sql: `CASE WHEN LOWER(${expression}) LIKE ? ESCAPE '\\' THEN 0 ELSE 1 END`, params: [`${escapeLike(whole)}%`] };
}

function existingTables(db) {
  return new Set(db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((row) => row.name));
}

// Access to an assignment: Partner and Admin see every live one, others only their own.
function scope(context) {
  if (context.hasGlobalEngagementAccess) return { sql: '', params: [] };
  return { sql: ' AND e.id IN (SELECT engagement_id FROM engagement_assignments WHERE user_id = ?)', params: [context.userId] };
}

const CONTEXT_COLUMNS = `e.id AS engagement_id, e.name AS engagement_name, e.financial_year AS financial_year,
  e.client_id AS client_id, COALESCE(c.name, e.client_name) AS client_name`;
const CONTEXT_JOINS = 'JOIN engagements e ON e.id = {link} LEFT JOIN clients c ON c.id = e.client_id';

function toHit(row, kind, source) {
  return {
    kind,
    id: String(row.id),
    name: row.name,
    source,
    clientId: row.client_id ?? null,
    clientName: row.client_name ?? '',
    engagementId: row.engagement_id ?? null,
    engagementName: row.engagement_name ?? null,
    financialYear: row.financial_year ?? null,
    snippet: '',
    programId: null,
    clauseKey: null,
  };
}

// One file source: `from` joins the source table to its assignment (alias e) and, optionally, clients (c).
function fileQuery(db, context, parsed, { select, nameExpr, sortExpr, from, extra = '', extraParams = [], source }) {
  const words = wordsClause(nameExpr, parsed.words);
  const rank = rankClause(nameExpr, parsed.whole);
  const access = scope(context);
  const sql = `SELECT ${select}, ${CONTEXT_COLUMNS}, ${sortExpr} AS sort_at, ${rank.sql} AS rank
    FROM ${from}
    WHERE e.deleted_at IS NULL${access.sql} AND ${words.sql}${extra}
    ORDER BY rank, sort_at DESC LIMIT ?`;
  const params = [...rank.params, ...access.params, ...words.params, ...extraParams, LIMIT + 1];
  return db.prepare(sql).all(...params).map((row) => ({ hit: toHit(row, 'file', source), rank: row.rank, sortAt: row.sort_at ?? '' }));
}

function evidenceHits(db, context, parsed) {
  return fileQuery(db, context, parsed, {
    source: 'evidence', select: 'f.id AS id, f.name AS name', nameExpr: 'f.name', sortExpr: 'f.created_at',
    from: `evidence_files f ${CONTEXT_JOINS.replace('{link}', 'f.engagement_id')}`,
  });
}

function programmeHits(db, context, parsed, tables) {
  // A programme attachment that is also a vault file of the same assignment is shown as the vault file.
  // Only when that vault row matches the typed words too; otherwise the user would get neither.
  const vault = wordsClause('v.name', parsed.words);
  const hasVault = tables.has('evidence_files');
  const extra = hasVault
    ? ` AND NOT EXISTS (SELECT 1 FROM evidence_files v WHERE v.engagement_id = e.id AND v.file_path = a.file_path AND ${vault.sql})` : '';
  return fileQuery(db, context, parsed, {
    extraParams: hasVault ? vault.params : [],
    source: 'programme', select: 'a.id AS id, a.file_name AS name', nameExpr: 'a.file_name', sortExpr: 'a.uploaded_at', extra,
    from: `audit_program_attachments a JOIN audit_programs_new p ON p.id = a.audit_program_id
      ${CONTEXT_JOINS.replace('{link}', 'p.engagement_id')}`,
  });
}

function caatHits(db, context, parsed) {
  return fileQuery(db, context, parsed, {
    source: 'caat', select: 'f.id AS id, f.file_name AS name', nameExpr: 'f.file_name', sortExpr: 'f.created_at',
    from: `caat_source_files f ${CONTEXT_JOINS.replace('{link}', 'f.engagement_id')}`,
  });
}

function trialBalanceHits(db, context, parsed) {
  return fileQuery(db, context, parsed, {
    source: 'trial-balance', select: 't.id AS id, t.filename AS name', nameExpr: 't.filename', sortExpr: 't.uploaded_at',
    from: `trial_balances t JOIN entity_periods ep ON ep.id = t.entity_period_id
      ${CONTEXT_JOINS.replace('{link}', 'ep.engagement_id')}`,
  });
}

// The Permanent File helpers are loaded here, not at the top, so a failure in them cannot break the other sources.
function permanentFileHelpers() {
  try {
    const { can, restricted } = require('./permanent-file/actions.cjs');
    return typeof can === 'function' && typeof restricted === 'function' ? { can, restricted } : null;
  } catch {
    return null;
  }
}

function permanentFileHits(db, context, parsed, tables) {
  const helpers = permanentFileHelpers();
  if (!helpers) return [];
  const hasFlags = tables.has('paf_document_flags');
  const hasVersionFlags = tables.has('paf_version_flags');
  const hasVersions = tables.has('permanent_file_versions');

  const nameWords = wordsClause('d.name', parsed.words);
  const rank = rankClause('d.name', parsed.whole);
  const access = scope(context);
  let match = `(${nameWords.sql})`;
  let matchParams = nameWords.params;
  if (hasVersions) {
    const versionWords = wordsClause('v.file_name', parsed.words);
    const live = hasVersionFlags
      ? ' AND NOT EXISTS (SELECT 1 FROM paf_version_flags vf WHERE vf.version_id = v.id AND vf.disposed_at IS NOT NULL)' : '';
    match = `(${nameWords.sql} OR EXISTS (SELECT 1 FROM permanent_file_versions v WHERE v.document_id = d.id AND ${versionWords.sql}${live}))`;
    matchParams = [...nameWords.params, ...versionWords.params];
  }
  // The assignment the document opens with: the newest live one of the client that the user may open.
  const sql = `SELECT d.id AS id, d.name AS name, d.created_at AS sort_at, ${rank.sql} AS rank, ${CONTEXT_COLUMNS}
    FROM permanent_file_documents d
    JOIN engagements e ON e.id = (
      SELECT e.id FROM engagements e
      WHERE e.client_id = d.client_id AND e.deleted_at IS NULL${access.sql}
      ORDER BY e.created_at DESC, e.id DESC LIMIT 1)
    LEFT JOIN clients c ON c.id = e.client_id
    WHERE ${match}
    ORDER BY rank, sort_at DESC, d.id LIMIT ? OFFSET ?`;

  const mayOpenRestricted = new Map();
  const out = [];
  for (let offset = 0; out.length <= LIMIT; offset += PF_PAGE) {
    const rows = db.prepare(sql).all(...rank.params, ...access.params, ...matchParams, PF_PAGE, offset);
    for (const row of rows) {
      if (hasFlags && helpers.restricted(db, row.id)) {
        if (!mayOpenRestricted.has(row.client_id)) {
          let allowed = false;
          try { allowed = helpers.can(db, context, row.client_id, 'sensitive') === true; } catch { allowed = false; }
          mayOpenRestricted.set(row.client_id, allowed);
        }
        if (!mayOpenRestricted.get(row.client_id)) continue;
      }
      out.push({ hit: toHit(row, 'file', 'permanent-file'), rank: row.rank, sortAt: row.sort_at ?? '' });
      if (out.length > LIMIT) break;
    }
    if (rows.length < PF_PAGE) break;
  }
  return out;
}

// ---- Typed content: review notes, risks, working paper boxes, tax audit remarks ----

const COMMENT_ON_BOX = 'Comment on a working paper';

function noteHit(row, source, name, text, programId = null, clauseKey = null) {
  return { ...toHit(row, 'note', source), name, snippet: text, programId, clauseKey };
}

const firstTextWith = (parts, words) => {
  const lowered = parts.map((part) => (part || '').toLowerCase());
  const index = lowered.findIndex((part) => words.some((word) => part.includes(word)));
  return index === -1 ? parts.find((part) => part) || '' : parts[index];
};

const tidy = (value) => (value === null || value === undefined ? '' : String(value).replace(/\s+/g, ' ').trim());

// Plain-text columns are filtered fully in SQL, like file names.
function plainNoteQuery(db, context, parsed, { select, expression, nameExpr, sortExpr, from, source, build }) {
  const words = wordsClause(expression, parsed.words);
  const rank = rankClause(nameExpr, parsed.whole);
  const access = scope(context);
  const sql = `SELECT ${select}, ${CONTEXT_COLUMNS}, ${sortExpr} AS sort_at, ${rank.sql} AS rank
    FROM ${from}
    WHERE e.deleted_at IS NULL${access.sql} AND ${words.sql}
    ORDER BY rank, sort_at DESC, 1 LIMIT ?`;
  const params = [...rank.params, ...access.params, ...words.params, LIMIT + 1];
  return db.prepare(sql).all(...params).map((row) => {
    const made = build(row);
    return { hit: noteHit(row, source, made.name, snippet(made.text, parsed.words, SNIPPET_MAX), made.programId, made.clauseKey), rank: row.rank, sortAt: row.sort_at ?? '' };
  });
}

const BOX_TITLE_FREE = "CASE WHEN SUBSTR(n.title, 1, 5) = 'Box: ' THEN '' ELSE COALESCE(n.title, '') END";

function reviewNoteHits(db, context, parsed) {
  return plainNoteQuery(db, context, parsed, {
    source: 'review-note',
    select: 'n.id AS id, n.title AS title, n.content AS content, n.response AS response',
    // A title starting "Box: " is an internal id: it takes no part in the match, the ranking or the snippet.
    expression: `${BOX_TITLE_FREE} || ' ' || COALESCE(n.content, '') || ' ' || COALESCE(n.response, '')`,
    nameExpr: BOX_TITLE_FREE,
    sortExpr: 'COALESCE(n.updated_at, n.created_at)',
    from: `review_notes n ${CONTEXT_JOINS.replace('{link}', 'n.engagement_id')}`,
    build: (row) => ({
      name: String(row.title ?? '').startsWith('Box: ') ? COMMENT_ON_BOX : row.title,
      text: tidy(firstTextWith([tidy(row.content), tidy(row.response), String(row.title ?? '').startsWith('Box: ') ? '' : tidy(row.title)], parsed.words)),
    }),
  });
}

function riskHits(db, context, parsed) {
  return plainNoteQuery(db, context, parsed, {
    source: 'risk',
    select: 'r.id AS id, r.risk_area AS risk_area, r.description AS description, r.audit_response AS audit_response, r.key_controls AS key_controls',
    expression: "COALESCE(r.risk_area, '') || ' ' || COALESCE(r.description, '') || ' ' || COALESCE(r.audit_response, '') || ' ' || COALESCE(r.key_controls, '')",
    nameExpr: 'r.risk_area',
    sortExpr: 'COALESCE(r.updated_at, r.created_at)',
    from: `risks r ${CONTEXT_JOINS.replace('{link}', 'r.engagement_id')}`,
    build: (row) => ({
      name: row.risk_area,
      text: tidy(firstTextWith([tidy(row.description), tidy(row.audit_response), tidy(row.key_controls), tidy(row.risk_area)], parsed.words)),
    }),
  });
}

// HTML columns: SQL only keeps non-empty rows of assignments the user may open; the rows are read
// newest first in pages, turned into plain text and kept when every typed word is in it. At most
// `cap` rows are examined; stops once LIMIT + 1 matches are found (enough to know there are more).
function htmlNoteQuery(db, context, parsed, cap, { select, nonEmpty, sortExpr, from, source, build, order, accept, pageRule, extraSql = '', extraParams = [] }) {
  const access = scope(context);
  const sql = `SELECT ${select}, ${CONTEXT_COLUMNS}, ${sortExpr} AS sort_at
    FROM ${from}
    WHERE e.deleted_at IS NULL${access.sql} AND (${nonEmpty})${extraSql}
    ORDER BY sort_at DESC, ${order} LIMIT ? OFFSET ?`;
  const out = [];
  let examined = 0;
  while (examined < cap && out.length <= LIMIT) {
    const size = Math.min(NOTE_PAGE, cap - examined);
    const rows = db.prepare(sql).all(...access.params, ...extraParams, size, examined);
    examined += rows.length;
    for (const row of rows) {
      if (accept && !accept(row)) continue;
      const made = build(row);
      const { plain, page } = cachedPlain(db, source, row.id, row.sort_at, made.parts, pageRule);
      const joined = plain.join(' ').toLowerCase();
      if (!parsed.words.every((word) => joined.includes(word))) continue;
      // pageRule (working papers): the page's own filter must find the words too, or the click lands on nothing.
      if (pageRule) {
        const onPage = page.join(' ');
        if (!parsed.words.every((word) => onPage.includes(word))) continue;
      }
      const text = firstTextWith(plain, parsed.words);
      out.push({
        hit: noteHit(row, source, made.name, snippet(text, parsed.words, SNIPPET_MAX), made.programId, made.clauseKey),
        rank: made.name.toLowerCase().startsWith(parsed.whole) ? 0 : 1,
        sortAt: row.sort_at ?? '',
      });
      if (out.length > LIMIT) break;
    }
    if (rows.length < size) break;
  }
  return out;
}

function workingPaperHits(db, context, parsed, cap) {
  return htmlNoteQuery(db, context, parsed, cap, {
    source: 'working-paper',
    pageRule: true,
    select: 'b.id AS id, b.header AS header, b.content AS content, s.name AS section_name, p.id AS program_id',
    nonEmpty: "b.content IS NOT NULL AND b.content <> '' AND b.content <> '0'",
    sortExpr: 'COALESCE(b.updated_at, b.created_at)',
    order: 'b.id',
    from: `audit_program_boxes b JOIN audit_program_sections s ON s.id = b.section_id
      JOIN audit_programs_new p ON p.id = s.audit_program_id ${CONTEXT_JOINS.replace('{link}', 'p.engagement_id')}`,
    build: (row) => ({ name: boxPlaceName(row.section_name, row.header), parts: [row.content], programId: row.program_id, clauseKey: null }),
  });
}

// The clause row must be of the statutory version of its own tax_audit_engagements row (Form 3CD and
// Form No. 26 are separate audit rows per assignment, each with its own clause rows).
function taxRemarkHits(db, context, parsed, cap) {
  return htmlNoteQuery(db, context, parsed, cap, {
    source: 'tax-remark',
    select: 'r.id AS id, r.clause_key AS clause_key, r.clause_no AS clause_no, r.auditor_remarks_html AS remarks, r.qualification_text_html AS qualification, ta.statutory_version AS audit_version',
    nonEmpty: "COALESCE(r.auditor_remarks_html, '') <> '' OR COALESCE(r.qualification_text_html, '') <> ''",
    sortExpr: 'COALESCE(r.updated_at, r.created_at)',
    order: 'r.id',
    accept: taxRowOpensOnScreen,
    // Only the pairs of audit version and key kind the screens open; the year choice is made in JS.
    extraSql: " AND ((ta.statutory_version = ? AND r.clause_key LIKE 'f26\\_%' ESCAPE '\\') OR (ta.statutory_version = ? AND r.clause_key NOT LIKE 'f26\\_%' ESCAPE '\\'))",
    extraParams: [FORM26_VERSION, FORM3CD_VERSION],
    from: `tax_audit_clause_responses r JOIN tax_audit_engagements ta ON ta.id = r.tax_audit_id AND r.statutory_version = ta.statutory_version
      ${CONTEXT_JOINS.replace('{link}', 'ta.engagement_id')}`,
    build: (row) => ({ name: clausePlaceName(row.clause_no), parts: [row.remarks, row.qualification], programId: null, clauseKey: row.clause_key }),
  });
}

function noteHits(db, context, parsed, tables, cap) {
  const sources = [
    [['review_notes'], () => reviewNoteHits(db, context, parsed)],
    [['risks'], () => riskHits(db, context, parsed)],
    [['audit_program_boxes', 'audit_program_sections', 'audit_programs_new'], () => workingPaperHits(db, context, parsed, cap)],
    [['tax_audit_clause_responses', 'tax_audit_engagements'], () => taxRemarkHits(db, context, parsed, cap)],
  ];
  const found = [];
  for (const [needed, read] of sources) {
    if (!needed.every((table) => tables.has(table))) continue;
    // A problem in one typed source (for example an older table layout) must not hide files and assignments.
    try { found.push(...read()); } catch { /* source skipped */ }
  }
  return found;
}

function assignmentHits(db, context, parsed) {
  const access = scope(context);
  const words = wordsClause("(e.name || ' ' || COALESCE(c.name, e.client_name, '') || ' ' || COALESCE(e.financial_year, ''))", parsed.words);
  const rank = `CASE WHEN LOWER(e.name) LIKE ? ESCAPE '\\' OR LOWER(COALESCE(c.name, e.client_name, '')) LIKE ? ESCAPE '\\' THEN 0 ELSE 1 END`;
  const prefix = `${escapeLike(parsed.whole)}%`;
  const sql = `SELECT e.id AS id, e.name AS name, e.created_at AS sort_at, ${rank} AS rank, ${CONTEXT_COLUMNS}
    FROM engagements e LEFT JOIN clients c ON c.id = e.client_id
    WHERE e.deleted_at IS NULL${access.sql} AND ${words.sql}
    ORDER BY rank, sort_at DESC LIMIT ?`;
  return db.prepare(sql).all(prefix, prefix, ...access.params, ...words.params, LIMIT + 1)
    .map((row) => ({ hit: toHit(row, 'assignment', null), rank: row.rank, sortAt: row.sort_at ?? '' }));
}

function order(entries) {
  return entries.sort((a, b) => a.rank - b.rank
    || (a.sortAt < b.sortAt ? 1 : a.sortAt > b.sortAt ? -1 : 0)
    || (a.hit.name < b.hit.name ? -1 : a.hit.name > b.hit.name ? 1 : 0)
    || (a.hit.id < b.hit.id ? -1 : a.hit.id > b.hit.id ? 1 : 0));
}

function cut(entries) {
  const sorted = order(entries);
  return { list: sorted.slice(0, LIMIT).map((entry) => entry.hit), more: sorted.length > LIMIT };
}

/**
 * T-141 step 15: a Vault file found here carries every place it is used (`uses`: module, label and route), from the
 * evidence-links service itself, so every kind it registers is covered and named as the "Used in" column names it.
 * Loaded here, not at the top (that module uses this one's place names), and a failure leaves the files as they are.
 * Only a file used somewhere gets `uses`.
 */
function withEvidenceUses(db, hits) {
  let openableUsesOfFile;
  try {
    ({ openableUsesOfFile } = require('./evidence-links.cjs'));
  } catch {
    return;
  }
  for (const hit of hits) {
    if (hit.source !== 'evidence') continue;
    try {
      const uses = openableUsesOfFile(db, hit.id);
      if (uses.length) hit.uses = uses;
    } catch { /* the file stays without its places */ }
  }
}

function searchAll(db, context, text, options = {}) {
  const parsed = parseText(text);
  if (!parsed) return EMPTY();
  const tables = existingTables(db);
  if (!tables.has('engagements')) return EMPTY();

  const files = [];
  const sources = [
    [['evidence_files'], () => evidenceHits(db, context, parsed)],
    [['audit_program_attachments', 'audit_programs_new'], () => programmeHits(db, context, parsed, tables)],
    [['caat_source_files'], () => caatHits(db, context, parsed)],
    [['permanent_file_documents'], () => permanentFileHits(db, context, parsed, tables)],
    [['trial_balances', 'entity_periods'], () => trialBalanceHits(db, context, parsed)],
  ];
  for (const [needed, read] of sources) {
    if (needed.every((table) => tables.has(table))) files.push(...read());
  }
  const fileResult = cut(files);
  withEvidenceUses(db, fileResult.list);
  const assignmentResult = cut(assignmentHits(db, context, parsed));
  const requestedCap = options && Number.isInteger(options.noteScanCap) && options.noteScanCap > 0 ? options.noteScanCap : NOTE_SCAN_CAP;
  const noteResult = cut(noteHits(db, context, parsed, tables, requestedCap));
  return {
    files: fileResult.list, filesMore: fileResult.more,
    assignments: assignmentResult.list, assignmentsMore: assignmentResult.more,
    notes: noteResult.list, notesMore: noteResult.more,
  };
}

function createGlobalSearchHandler({ getDb, getContext }) {
  return async (event, payload) => {
    let context;
    let db;
    try {
      db = getDb();
      context = getContext(db, event);
    } catch (error) {
      const signedOut = error instanceof Error && error.message === 'Authentication required.';
      return { success: false, error: signedOut ? 'Authentication required.' : 'Search could not be completed.' };
    }
    try {
      const text = payload && typeof payload === 'object' ? payload.text : '';
      return { success: true, data: searchAll(db, context, text) };
    } catch {
      return { success: false, error: 'Search could not be completed.' };
    }
  };
}

module.exports = { createGlobalSearchHandler, searchAll, boxPlaceName, clausePlaceName, taxRowOpensOnScreen, LIMIT, MIN_LENGTH, NOTE_SCAN_CAP, TEXT_CACHE_MAX, clearNoteTextCache: () => { textCaches = new WeakMap(); },
  textCacheStats: (db) => { const state = textCaches.get(db); return state ? { entries: state.map.size, chars: state.chars } : { entries: 0, chars: 0 }; },
  setTextCacheCharLimit: (limit) => { textCacheChars = Number.isInteger(limit) && limit > 0 ? limit : TEXT_CACHE_MAX_CHARS; } };
