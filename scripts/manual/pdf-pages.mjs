// Renders the pages of a PDF to PNG files (T-117), to look at the manual after it is built.
//   node scripts/manual/pdf-pages.mjs docs/User_Manual.pdf <outDir> [scale]
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

const root = process.cwd();
const require = createRequire(path.join(root, 'package.json'));
const { createCanvas } = require('@napi-rs/canvas');
const pdfjs = await import(pathToFileURL(path.join(root, 'node_modules', 'pdfjs-dist', 'legacy', 'build', 'pdf.mjs')).href);
const [file, out, scale = '0.9'] = process.argv.slice(2);
const doc = await pdfjs.getDocument({ data: new Uint8Array(fs.readFileSync(file)), useSystemFonts: true }).promise;
console.log('pages', doc.numPages);
fs.mkdirSync(out, { recursive: true });
for (let i = 1; i <= doc.numPages; i += 1) {
  const page = await doc.getPage(i);
  const vp = page.getViewport({ scale: Number(scale) });
  const canvas = createCanvas(Math.round(vp.width), Math.round(vp.height));
  await page.render({ canvasContext: canvas.getContext('2d'), viewport: vp, canvas }).promise;
  fs.writeFileSync(path.join(out, `p${String(i).padStart(2, '0')}.png`), canvas.toBuffer('image/png'));
}
