import { useEffect, useRef, useState } from 'react';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

const MAX_PAGES = 30;
const asset = (name: string) => new URL(`./pdf-tools/pdfjs/${name}/`, document.baseURI).href;

/** Draws a PDF onto canvases. No scripts, forms or links of the file are run or followed. */
export default function PdfPreview({ url }: { url: string }) {
  const host = useRef<HTMLDivElement>(null);
  const [message, setMessage] = useState('Opening…');

  useEffect(() => {
    let cancelled = false;
    let worker: Worker | null = null;
    const target = host.current;
    (async () => {
      const pdfjs = await import('pdfjs-dist');
      const bytes = new Uint8Array(await (await fetch(url)).arrayBuffer());
      // A real worker passed as a port: from file:// pdf.js would otherwise use a blob worker.
      worker = new Worker(workerUrl, { type: 'module', name: 'vera-paf-preview' });
      const task = pdfjs.getDocument({
        data: bytes, worker: new pdfjs.PDFWorker({ port: worker as never }),
        cMapUrl: asset('cmaps'), cMapPacked: true, standardFontDataUrl: asset('standard_fonts'), wasmUrl: asset('wasm'), iccUrl: asset('iccs'),
        isEvalSupported: false, enableXfa: false,
      });
      const pdf = await task.promise;
      const pages = Math.min(pdf.numPages, MAX_PAGES);
      for (let number = 1; number <= pages && !cancelled; number += 1) {
        const page = await pdf.getPage(number);
        const viewport = page.getViewport({ scale: 1.4 });
        const canvas = document.createElement('canvas');
        canvas.width = viewport.width;
        canvas.height = viewport.height;
        canvas.className = 'mx-auto mb-3 max-w-full border';
        canvas.setAttribute('role', 'img');
        canvas.setAttribute('aria-label', `Page ${number}`);
        await page.render({ canvas, canvasContext: canvas.getContext('2d')!, viewport }).promise;
        if (!cancelled) target?.appendChild(canvas);
      }
      if (!cancelled) setMessage(pdf.numPages > MAX_PAGES ? `First ${MAX_PAGES} of ${pdf.numPages} pages. Download to see the rest.` : '');
    })().catch(() => { if (!cancelled) setMessage('This PDF could not be previewed.'); });
    return () => {
      cancelled = true;
      worker?.terminate();
      target?.replaceChildren();
    };
  }, [url]);

  return <div className="max-h-[65vh] overflow-auto">
    {message && <p className="text-subtle">{message}</p>}
    <div ref={host} />
  </div>;
}
