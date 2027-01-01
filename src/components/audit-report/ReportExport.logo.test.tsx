// The Word letterhead must draw the CA India logo with the proportions of the image file.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import JSZip from 'jszip';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ReportExport } from './ReportExport';

vi.mock('@/hooks/useCAROClauseResponses', () => ({ useCAROClauseResponses: () => ({ responses: [] }) }));
vi.mock('@/hooks/useCAROClauseLibrary', () => ({ useCAROClauseLibrary: () => ({ clauses: [] }) }));
vi.mock('@/hooks/useCaroSource', () => ({ useCaroSource: () => ({ loading: false, error: '', source: 'questionnaire', toolAnswered: false, questionnaireStarted: false, report: null }) }));
vi.mock('@/hooks/useFirmSettings', () => ({ useFirmSettings: () => ({ firmSettings: { firm_name: 'Synthetic & Co', address: 'Synthetic Road' } }) }));
vi.mock('@/hooks/usePartners', () => ({ usePartners: () => ({ getPartnerById: () => null }) }));
vi.mock('@/hooks/useKeyAuditMatters', () => ({ useKeyAuditMatters: () => ({ kams: [] }) }));
vi.mock('@/contexts/EngagementContext', () => ({ useEngagement: () => ({ currentEngagement: { client_name: 'Synthetic Client', financial_year: '2025-26' } }) }));
vi.mock('@/hooks/useAuditReportContent', () => ({ useAuditReportContent: () => ({ content: null }) }));
vi.mock('@/hooks/useIFCReportContent', () => ({ useIFCReportContent: () => ({ content: null }) }));
// T-141: the signed-report field has no part in the letterhead (and its Vault list needs a window).
vi.mock('@/components/evidence/EvidenceLinksField', () => ({ EvidenceLinksField: () => null }));
vi.mock('@/hooks/useAuditReportDocument', () => ({ useAuditReportDocument: () => ({ document: { content_html: '<p>Synthetic report text</p>' } }) }));
vi.mock('@/utils/auditReportPreviewHtml', () => ({
  reportSignatureLines: () => [],
  buildCaroPreviewHtml: () => '',
  buildIfcPreviewHtml: () => '',
  buildMainReportPreviewHtml: () => '',
}));

// No DOM library is installed: keep the button's own click handler and call it directly.
const handlers = vi.hoisted(() => new Map<string, () => Promise<void>>());
vi.mock('@/components/ui/button', async () => {
  const { renderToStaticMarkup: text } = await import('react-dom/server');
  return {
    Button: ({ children, onClick }: { children?: React.ReactNode; onClick?: () => Promise<void> }) => {
      if (onClick) handlers.set(text(<>{children}</>).replace(/<[^>]*>/g, '').trim(), onClick);
      return <button>{children}</button>;
    },
  };
});
// The HTML converter needs a DOM and has no part in the letterhead.
vi.mock('@/utils/htmlToDocx', async () => {
  const { Paragraph } = await import('docx');
  return { convertHtmlToDocxElements: () => [new Paragraph('Synthetic report text')] };
});

const logo = readFileSync(path.resolve(__dirname, '../../assets/ca-india-logo.jpg'));

// Pixel size from the JPEG start-of-frame segment.
function jpegSize(bytes: Buffer) {
  let at = 2;
  while (at < bytes.length) {
    const marker = bytes[at + 1];
    if (marker >= 0xc0 && marker <= 0xc3) return { height: bytes.readUInt16BE(at + 5), width: bytes.readUInt16BE(at + 7) };
    at += 2 + bytes.readUInt16BE(at + 2);
  }
  throw new Error('No frame header in JPEG');
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('Word letterhead logo', () => {
  it('keeps the proportions of ca-india-logo.jpg', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ arrayBuffer: async () => new Uint8Array(logo).buffer })));
    let saved: Blob | undefined;
    vi.spyOn(URL, 'createObjectURL').mockImplementation((blob) => { saved = blob as Blob; return 'blob:synthetic'; });
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    vi.stubGlobal('document', { createElement: () => ({ click: () => {} }), body: { appendChild: () => {}, removeChild: () => {} } });

    const setup = { caro_applicable_status: 'not_applicable', ifc_applicable: false, company_profit_or_loss: 'profit' };
    renderToStaticMarkup(<ReportExport engagementId="synthetic" setup={setup as never} />);
    await handlers.get('Download Word')!();
    expect(saved).toBeDefined();
    const zip = await JSZip.loadAsync(await saved!.arrayBuffer());
    const headerName = Object.keys(zip.files).find((name) => /^word\/header\d*\.xml$/.test(name))!;
    const extent = /<wp:extent cx="(\d+)" cy="(\d+)"/.exec(await zip.file(headerName)!.async('string'))!;
    const [cx, cy] = [Number(extent[1]), Number(extent[2])];

    const image = jpegSize(logo);
    expect(cx / cy).toBeCloseTo(image.width / image.height, 1);
    // Same width as before (132 px), so the logo does not move further towards the firm name.
    expect(cx).toBe(132 * 9525);
  });
});
