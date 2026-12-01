// Builds the user manual (T-117): docs/User_Manual.docx and docs/User_Manual.pdf from the screenshots in
// docs/screenshots and the text in screens.cjs and manual-text.cjs.
//   node scripts/manual/build-manual.cjs
// The PDF needs LibreOffice (soffice) on the machine.
const fs = require('node:fs'); const path = require('node:path'); const { spawnSync } = require('node:child_process');
const sharp = require('sharp');
const {
  Document, Packer, Paragraph, TextRun, ImageRun, Table, TableRow, TableCell, WidthType, AlignmentType, BorderStyle, ShadingType,
  Footer, PageNumber, PageBreak, HeadingLevel, TableLayoutType, VerticalAlign,
} = require('docx');
const SCREENS = require('./screens.cjs');
const T = require('./manual-text.cjs');

const root = path.resolve(__dirname, '..', '..');
const shotsDir = path.join(root, 'docs', 'screenshots');
const outDocx = path.join(root, 'docs', 'User_Manual.docx');
const FONT = 'Arial';
const BLUE = '2265C3'; const INK = '0F172A'; const MUTED = '475569'; const LINE = 'CBD5E1'; const TINT = 'EAF1FB';
const PAGE_W = 11906; const MARGIN = 850; const CONTENT_W = PAGE_W - 2 * MARGIN; // twips

const run = (text, o = {}) => new TextRun({ text, font: FONT, size: o.size || 19, bold: o.bold, color: o.color || INK, italics: o.italics });
const para = (children, o = {}) => new Paragraph({ children: typeof children === 'string' ? [run(children, o)] : Array.isArray(children) ? children : [children], spacing: { before: o.before ?? 0, after: o.after ?? 80, line: o.line || 264 }, alignment: o.align, keepNext: o.keepNext, ...(o.extra || {}) });
const h1 = (text) => new Paragraph({ heading: HeadingLevel.HEADING_1, children: [run(text, { size: 34, bold: true, color: BLUE })], spacing: { before: 0, after: 120 }, keepNext: true });
const h2 = (text, o = {}) => new Paragraph({ heading: HeadingLevel.HEADING_2, children: [run(text, { size: 26, bold: true })], spacing: { before: o.before ?? 0, after: 60 }, keepNext: true });
const kicker = (text) => para(run(text.toUpperCase(), { size: 15, bold: true, color: MUTED }), { after: 20, keepNext: true });
const border = { style: BorderStyle.SINGLE, size: 4, color: LINE };
const borders = { top: border, bottom: border, left: border, right: border };
const cell = (children, w, o = {}) => new TableCell({
  children: Array.isArray(children) ? children : [children], width: { size: w, type: WidthType.DXA }, borders,
  shading: o.fill ? { type: ShadingType.CLEAR, fill: o.fill, color: 'auto' } : undefined, verticalAlign: VerticalAlign.TOP,
  margins: { top: 50, bottom: 50, left: 90, right: 90 },
});
const cellText = (text, o = {}) => para(run(text, { size: o.size || 16, bold: o.bold, color: o.color }), { after: 0, line: 240 });
const pageBreak = () => new Paragraph({ children: [new PageBreak()] });

function table(widths, header, rows, o = {}) {
  const head = new TableRow({ tableHeader: true, cantSplit: true, children: header.map((t, i) => cell(cellText(t, { bold: true, size: 16, color: 'FFFFFF' }), widths[i], { fill: BLUE })) });
  const body = rows.map((r, ri) => new TableRow({ cantSplit: true, children: r.map((t, i) => cell(cellText(t, { size: o.size || 16, bold: i === (o.boldCol ?? 1) }), widths[i], { fill: ri % 2 ? 'F8FAFC' : undefined })) }));
  return new Table({ width: { size: widths.reduce((a, b) => a + b, 0), type: WidthType.DXA }, columnWidths: widths, layout: TableLayoutType.FIXED, rows: [head, ...body] });
}

const callout = (title, lines, fill = TINT) => new Table({
  width: { size: CONTENT_W, type: WidthType.DXA }, columnWidths: [CONTENT_W], layout: TableLayoutType.FIXED,
  rows: [new TableRow({ cantSplit: true, children: [new TableCell({
    width: { size: CONTENT_W, type: WidthType.DXA }, borders: { top: { style: BorderStyle.SINGLE, size: 4, color: BLUE }, bottom: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' }, left: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' }, right: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' } },
    shading: { type: ShadingType.CLEAR, fill, color: 'auto' }, margins: { top: 70, bottom: 70, left: 140, right: 140 },
    children: [para(run(title, { size: 17, bold: true, color: BLUE }), { after: 30 }), ...lines.map((l) => para(run(`• ${l}`, { size: 16 }), { after: 20, line: 240 }))],
  })] })],
});

async function imageRun(file, widthPx) {
  const buf = await sharp(file).png({ palette: true, quality: 92, compressionLevel: 9 }).toBuffer();
  const meta = await sharp(buf).metadata();
  return new ImageRun({ type: 'png', data: buf, transformation: { width: widthPx, height: Math.round(widthPx * meta.height / meta.width) }, altText: { title: 'Screenshot', description: 'Screenshot of the screen described below', name: path.basename(file) } });
}

/** The one-page workflow diagram, drawn as SVG and placed as a picture. */
async function workflowImage() {
  const boxes = T.workflow.boxes; const W = 1500; const bw = 310; const bh = 110;
  const pos = [[20, 40], [370, 40], [720, 40], [1070, 40], [1070, 250], [720, 250], [370, 250], [20, 250], [370, 460], [720, 460]];
  const arrows = [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6], [6, 7], [6, 8], [8, 9]];
  const edge = (a, b) => { const [ax, ay] = pos[a]; const [bx, by] = pos[b]; const sx = ax + bw / 2; const sy = ay + bh / 2; const ex = bx + bw / 2; const ey = by + bh / 2;
    const dx = ex - sx; const dy = ey - sy; const k = Math.min(Math.abs(bw / 2 / (dx || 1e-9)), Math.abs(bh / 2 / (dy || 1e-9)));
    return `<line x1="${sx + dx * k * 0.98}" y1="${sy + dy * k * 0.98}" x2="${ex - dx * k * 0.98}" y2="${ey - dy * k * 0.98}" stroke="#2265C3" stroke-width="3" marker-end="url(#a)"/>`; };
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="620" viewBox="0 0 ${W} 620"><defs><marker id="a" markerWidth="12" markerHeight="12" refX="10" refY="6" orient="auto"><path d="M0,0 L12,6 L0,12 z" fill="#2265C3"/></marker></defs><rect width="${W}" height="620" fill="#ffffff"/>
    ${arrows.map(([a, b]) => edge(a, b)).join('')}
    ${boxes.map(([t, s], i) => `<rect x="${pos[i][0]}" y="${pos[i][1]}" width="${bw}" height="${bh}" rx="14" fill="${i === 6 ? '#2265C3' : '#EAF1FB'}" stroke="#2265C3" stroke-width="2"/><text x="${pos[i][0] + bw / 2}" y="${pos[i][1] + 48}" text-anchor="middle" font-family="Arial" font-size="22" font-weight="700" fill="${i === 6 ? '#fff' : '#0F172A'}">${t.replace('&', '&amp;')}</text><text x="${pos[i][0] + bw / 2}" y="${pos[i][1] + 82}" text-anchor="middle" font-family="Arial" font-size="17" fill="${i === 6 ? '#fff' : '#475569'}">${s}</text>`).join('')}
  </svg>`;
  return sharp(Buffer.from(svg), { density: 144 }).png().toBuffer();
}

async function main() {
  const children = [];
  // ── Cover ──
  children.push(new Paragraph({ children: [], spacing: { before: 2600 } }));
  children.push(para(run(T.title, { size: 72, bold: true, color: BLUE }), { after: 60 }));
  children.push(para(run(T.subtitle, { size: 40, bold: true }), { after: 400 }));
  children.push(para(run(`Edition: ${T.edition}`, { size: 24 }), { after: 40 }));
  children.push(para(run(`Date: ${T.date}`, { size: 24 }), { after: 600 }));
  children.push(callout('Please read', T.disclaimer, 'FEF3C7'));
  children.push(para(run(T.coverNote, { size: 17, italics: true, color: MUTED }), { before: 300 }));
  children.push(pageBreak());

  // ── Getting started ──
  children.push(h1('Getting started in 5 steps'));
  children.push(para(run('Follow these once for each new client and year.', { color: MUTED }), { after: 160 }));
  T.steps.forEach(([title, text], i) => {
    children.push(new Table({ width: { size: CONTENT_W, type: WidthType.DXA }, columnWidths: [700, CONTENT_W - 700], layout: TableLayoutType.FIXED, rows: [new TableRow({ cantSplit: true, children: [
      new TableCell({ width: { size: 700, type: WidthType.DXA }, shading: { type: ShadingType.CLEAR, fill: BLUE, color: 'auto' }, verticalAlign: VerticalAlign.CENTER, borders, children: [para(run(String(i + 1), { size: 36, bold: true, color: 'FFFFFF' }), { align: AlignmentType.CENTER, after: 0 })] }),
      new TableCell({ width: { size: CONTENT_W - 700, type: WidthType.DXA }, borders, margins: { top: 100, bottom: 100, left: 160, right: 160 }, children: [para(run(title, { size: 22, bold: true }), { after: 30 }), para(run(text, { size: 18 }), { after: 0 })] }),
    ] })] }));
    children.push(para('', { after: 100 }));
  });
  children.push(pageBreak());

  // ── Workflow ──
  children.push(h1('How the modules connect'));
  children.push(para(run(T.workflow.caption, { color: MUTED }), { after: 160 }));
  const wf = await workflowImage();
  children.push(new Paragraph({ children: [new ImageRun({ type: 'png', data: wf, transformation: { width: 660, height: 273 }, altText: { title: 'Workflow', description: 'Workflow diagram of the modules', name: 'workflow.png' } })], spacing: { after: 160 } }));
  children.push(callout('Read the picture', ['Arrows show where information flows. Facts entered once (client, PAN, year) are reused by the later modules.', 'Tax Audit pulls from the client record, Setup and Evidence Vault, and feeds the Review Summary and the downloads.', 'Completion is the last step: it locks the file.']));
  children.push(pageBreak());

  // ── Screens ──
  let lastModule = '';
  for (const s of SCREENS) {
    const file = path.join(shotsDir, `${s.id}.png`);
    if (!fs.existsSync(file)) { console.warn('missing screenshot', s.id); continue; }
    children.push(kicker(s.module));
    children.push(h2(s.title));
    if (s.intro) children.push(para(run(s.intro), { after: 80 }));
    children.push(new Paragraph({ children: [await imageRun(file, 650)], spacing: { after: 90 }, keepNext: true }));
    if (s.callouts.length) {
      const widths = [420, 1700, 3000, 2300, 2100].map((w) => Math.round(w * CONTENT_W / 9520));
      children.push(table(widths, ['#', 'Button / Field', 'What it does', 'Why it is there', 'When to use it'], s.callouts.map((x, i) => [String(i + 1), x.name, x.what, x.why, x.when]), { boldCol: 1 }));
    }
    if (s.tips && s.tips.length) { children.push(para('', { after: 60 })); children.push(callout('Common mistakes and tips', s.tips)); }
    children.push(pageBreak());
    lastModule = s.module;
  }
  void lastModule;

  // ── Limits ──
  children.push(h1('Please read: limits of this beta'));
  children.push(callout('Professional judgment', T.disclaimer, 'FEF3C7'));
  children.push(para('', { after: 120 }));
  children.push(callout('What this beta does not do', T.limits));
  children.push(pageBreak());

  // ── FAQ ──
  children.push(h1('Frequently asked questions'));
  const fw = [3000, CONTENT_W - 3000];
  children.push(table(fw, ['Question', 'Answer'], T.faq, { size: 17, boldCol: 0 }));
  children.push(pageBreak());

  // ── Glossary ──
  children.push(h1('Glossary'));
  children.push(table([2400, CONTENT_W - 2400], ['Term', 'Meaning'], T.glossary, { size: 17, boldCol: 0 }));

  const doc = new Document({
    creator: 'ICAI VERA', title: `${T.title} ${T.subtitle}`, description: 'User manual',
    styles: { default: { document: { run: { font: FONT, size: 19 } } } },
    sections: [{
      properties: { page: { size: { width: PAGE_W, height: 16838 }, margin: { top: 760, bottom: 760, left: MARGIN, right: MARGIN } } },
      footers: { default: new Footer({ children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [run(`${T.title} ${T.subtitle} | ${T.edition} | Page `, { size: 15, color: MUTED }), new TextRun({ children: [PageNumber.CURRENT], font: FONT, size: 15, color: MUTED }), run(' of ', { size: 15, color: MUTED }), new TextRun({ children: [PageNumber.TOTAL_PAGES], font: FONT, size: 15, color: MUTED })] })] }) },
      children,
    }],
  });
  fs.writeFileSync(outDocx, await Packer.toBuffer(doc));
  console.log('wrote', outDocx, `${(fs.statSync(outDocx).size / 1e6).toFixed(1)} MB`);

  const soffice = ['C:/Program Files/LibreOffice/program/soffice.exe', 'C:/Program Files (x86)/LibreOffice/program/soffice.exe'].find((p) => fs.existsSync(p));
  if (!soffice) { console.warn('LibreOffice not found: PDF not made'); return; }
  const r = spawnSync(soffice, ['--headless', '--convert-to', 'pdf', '--outdir', path.join(root, 'docs'), outDocx], { encoding: 'utf8', timeout: 240000 });
  console.log(r.status === 0 ? 'wrote docs/User_Manual.pdf' : `PDF conversion failed: ${r.stderr || r.stdout}`);
}
main().catch((e) => { console.error(e); process.exit(1); });
