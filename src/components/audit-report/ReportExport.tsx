import { useMemo, useState } from 'react';
import { Panel, PanelBody, PanelHeader } from '@/components/vera/layout';
import { Button } from '@/components/ui/button';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { 
  Download, 
  FileText, 
  FileCheck,
  FileDown,
  Circle,
  AlertTriangle,
  CheckCircle2
} from 'lucide-react';
import { AuditReportSetup } from '@/hooks/useAuditReportSetup';
import { useCAROClauseResponses } from '@/hooks/useCAROClauseResponses';
import { useCAROClauseLibrary } from '@/hooks/useCAROClauseLibrary';
import { applicableCaroRows, caroResponseFromRow, caroStatus } from '@/lib/caroReport';
import { useCaroSource } from '@/hooks/useCaroSource';
import { caroToolAnnexure, caroToolRowDone, caroToolRowsFor, isConsolidatedCaro } from '@/lib/caroTool';
import { useFirmSettings } from '@/hooks/useFirmSettings';
import { usePartners } from '@/hooks/usePartners';
import { useKeyAuditMatters } from '@/hooks/useKeyAuditMatters';
import { useEngagement } from '@/contexts/EngagementContext';
import { useAuditReportContent } from '@/hooks/useAuditReportContent';
import { useIFCReportContent } from '@/hooks/useIFCReportContent';
import { toast } from 'sonner';
import jsPDF from 'jspdf';
import {
  Document,
  Packer,
  Paragraph,
  Table,
  TextRun,
  Header,
  Footer,
  ImageRun,
  BorderStyle,
  AlignmentType,
  HeadingLevel,
  PageBreak,
  HorizontalPositionRelativeFrom,
  VerticalPositionRelativeFrom,
  TextWrappingType,
} from 'docx';
import caIndiaLogo from '@/assets/ca-india-logo.jpg';
import { WordIcon } from '@/components/icons/WordIcon';
import { AuditReportGenerator } from '@/services/auditReportGenerator';
import { useAuditReportDocument } from '@/hooks/useAuditReportDocument';
import { EvidenceLinksField } from '@/components/evidence/EvidenceLinksField';
import { auditReportPlace } from '@/lib/reportEvidence';
import { reportFileName } from '@/lib/auditReportFileName';
import { longDateFromIso } from '@/lib/auditReportDates';
import { StatusChip } from './ui/StatusChip';
import { convertHtmlToDocxElements } from '@/utils/htmlToDocx';
import { REPORT_PREVIEW_STYLES } from '@/utils/auditReportPreviewStyles';
import { fitToPages } from '@/utils/pdfPages';
import { formatFinancialYearAsReportDate } from '@/utils/dateFormatting';
import {
  buildCaroPreviewHtml,
  buildIfcPreviewHtml,
  buildMainReportPreviewHtml,
  reportSignatureLines,
} from '@/utils/auditReportPreviewHtml';
import {
  CARO_REPORT_PREVIEW_SECTION,
  IFC_REPORT_PREVIEW_SECTION,
  MAIN_REPORT_PREVIEW_SECTION,
  CARO_REPORT_PREVIEW_TITLE,
  IFC_REPORT_PREVIEW_TITLE,
  MAIN_REPORT_PREVIEW_TITLE,
} from '@/data/auditReportPreviewSections';

const KAM_ENABLED = false;

// For the PDF only. html2canvas measures the text line with an image of its own in the body, which the app's
// "img { display: block }" would push down; and it draws bold words after everything else, so that a line moved to the
// next page shifted the bold words of earlier pages, unless each block is drawn on its own. The PDF fonts have no 600.
const PDF_STYLES = 'body > div > img { display: inline !important; } .preview-doc > * { position: relative; z-index: 0; } .preview-doc * { overflow: visible !important; } .preview-doc .heading, .preview-doc .subheading { font-weight: 700; }';

interface ReportExportProps {
  engagementId: string;
  setup: AuditReportSetup;
  /** T-141: the assignment is closed, so the signed report's files can be opened but not changed. */
  evidenceReadOnly?: boolean;
}

export function ReportExport({ engagementId, setup, evidenceReadOnly = false }: ReportExportProps) {
  const { responses } = useCAROClauseResponses(engagementId);
  const { clauses } = useCAROClauseLibrary();
  const caro = useCaroSource(engagementId);
  const { firmSettings } = useFirmSettings();
  const { getPartnerById } = usePartners();
  const { kams } = useKeyAuditMatters(engagementId);
  const { currentEngagement } = useEngagement();
  const { content: mainContent } = useAuditReportContent(engagementId);
  const { content: ifcContent, loading: ifcLoading } = useIFCReportContent(engagementId);
  const { document: mainPreviewDoc } = useAuditReportDocument(
    engagementId,
    MAIN_REPORT_PREVIEW_SECTION,
    MAIN_REPORT_PREVIEW_TITLE
  );
  const { document: ifcPreviewDoc } = useAuditReportDocument(
    engagementId,
    IFC_REPORT_PREVIEW_SECTION,
    IFC_REPORT_PREVIEW_TITLE
  );
  const { document: caroPreviewDoc } = useAuditReportDocument(
    engagementId,
    CARO_REPORT_PREVIEW_SECTION,
    CARO_REPORT_PREVIEW_TITLE
  );
  const [generating, setGenerating] = useState(false);
  const rawFinancialYear = currentEngagement?.financial_year || '2024-25';
  const financialYearLabel = formatFinancialYearAsReportDate(rawFinancialYear) || rawFinancialYear;

  // Get signing partner details
  const signingPartner = (setup as any).signing_partner_id 
    ? getPartnerById((setup as any).signing_partner_id) 
    : null;

  const reportGenerator = useMemo(() => {
    if (!setup || !mainContent) return null;
    return new AuditReportGenerator({
      setup,
      content: mainContent,
      kams,
      clientName: currentEngagement?.client_name || 'Company Name',
      financialYearLabel,
      firmSettings: firmSettings || undefined,
      signingPartner: signingPartner || undefined,
    });
  }, [setup, mainContent, kams, currentEngagement?.client_name, financialYearLabel, firmSettings, signingPartner]);

  const previewBlocks = useMemo(() => reportGenerator?.generateBlocks() ?? [], [reportGenerator]);
  const generatedMainPreviewHtml = useMemo(
    () => buildMainReportPreviewHtml(previewBlocks),
    [previewBlocks]
  );
  const generatedIfcPreviewHtml = useMemo(
    () =>
      buildIfcPreviewHtml({
        content: ifcContent,
        setup,
        firmSettings,
        signingPartner,
        clientName: currentEngagement?.client_name || 'Company Name',
        financialYear: financialYearLabel,
      }),
    [ifcContent, setup, firmSettings, signingPartner, currentEngagement?.client_name, financialYearLabel]
  );

  // Build report data from actual settings
  const reportData = {
    entityName: currentEngagement?.client_name || 'Company Name',
    financialYear: rawFinancialYear,
    financialYearLabel,
    auditorFirmName: firmSettings?.firm_name || 'Firm Name',
    auditorFirmRegNo: firmSettings?.firm_registration_no || '',
    auditorName: signingPartner?.name || 'Partner Name',
    auditorMembershipNo: signingPartner?.membership_number || '',
    auditorCity: (setup as any).report_city || '',
    auditorUDIN: (setup as any).udin || '',
    reportDate: (setup as any).report_date || new Date().toISOString().split('T')[0],
  };

  // Calculate completion stats
  // T-132: the CARO rows are the Order's own text (src/data/caro2020Clauses.ts); answers come from the saved responses.
  const applicableClauses = useMemo(() => applicableCaroRows(setup.caro_applicable_status), [setup.caro_applicable_status]);
  const caroResponses = useMemo(
    () => Object.fromEntries(responses.map((response) => [response.clause_id, caroResponseFromRow(response)])),
    [responses]
  );

  // The Reporting Tool's own clauses and words; the Questionnaire's for an assignment answered only there.
  const caroFromTool = caro.source === 'tool';
  const toolRows = useMemo(
    () => (caroFromTool && caro.report ? caroToolRowsFor(caro.report, isConsolidatedCaro(setup)) : null),
    [caroFromTool, caro.report, setup]
  );

  const generatedCaroPreviewHtml = useMemo(
    () => buildCaroPreviewHtml({
      ...(toolRows
        ? { ...caroToolAnnexure(toolRows), paragraph: caro.report?.paragraph, intro: isConsolidatedCaro(setup) ? '' : caro.report?.intro }
        : { responses: caroResponses, rows: applicableClauses }),
      clientName: currentEngagement?.client_name || '',
      financialYear: financialYearLabel,
      signature: reportSignatureLines({ setup, firmSettings, signingPartner }),
      annexureLetter: setup?.caro_annexure_letter || 'A',
    }),
    [toolRows, caro.report, caroResponses, applicableClauses, currentEngagement?.client_name, financialYearLabel, setup, firmSettings, signingPartner]
  );

  const resolvedMainPreviewHtml =
    mainPreviewDoc?.content_html?.trim() || (mainContent ? generatedMainPreviewHtml : '');
  const resolvedIfcPreviewHtml = ifcPreviewDoc?.content_html?.trim() || generatedIfcPreviewHtml;
  // The saved preview is the Questionnaire's.
  const savedCaroPreviewHtml = caroFromTool ? '' : caroPreviewDoc?.content_html?.trim() || '';
  const resolvedCaroPreviewHtml = savedCaroPreviewHtml || generatedCaroPreviewHtml;

  const includeIfc = Boolean(setup.ifc_applicable);
  const includeCaro = setup.caro_applicable_status !== 'not_applicable';
  const hasProfitOrLoss = Boolean(setup.company_profit_or_loss);

  const caroTotal = toolRows ? toolRows.length : applicableClauses.length;
  const caroDone = toolRows
    ? toolRows.filter(caroToolRowDone).length
    : applicableClauses.filter((row) => caroStatus(caroResponses[row.id]) === 'completed').length;
  // Nothing with a CARO annexure is made while its answers are not known.
  const caroProblem = !includeCaro ? ''
    : caro.loading ? 'The CARO answers are still loading. Try again in a moment.'
      : caro.error ? `The CARO answers could not be read. ${caro.error}`
        : caroFromTool && caro.toolAnswered && !toolRows ? 'Open CARO > Reporting Tool once, then download.'
          : '';

  const buildFullReportSections = () => {
    const sections = [resolvedMainPreviewHtml];
    if (includeIfc) sections.push(resolvedIfcPreviewHtml);
    if (includeCaro) sections.push(resolvedCaroPreviewHtml);
    return sections.filter((section) => section && section.trim());
  };

  const renderHtmlToPdf = async (html: string, filename: string) => {
    if (typeof document === 'undefined') {
      toast.error('PDF export is not available in this environment.');
      return;
    }
    // The off-screen position is on a holder: jsPDF copies the container with its own style, and an off-screen copy
    // came out as blank pages.
    const holder = document.createElement('div');
    holder.style.position = 'fixed';
    holder.style.left = '-10000px';
    holder.style.top = '0';
    const container = document.createElement('div');
    container.style.width = '595pt';
    // The PDF is drawn from this element: keep it light and dark-inked whatever theme is on screen.
    container.className = 'theme-paper';
    container.style.color = 'hsl(var(--foreground))';
    container.innerHTML = `<style>${REPORT_PREVIEW_STYLES}${PDF_STYLES}</style>${html}`;
    holder.appendChild(container);
    document.body.appendChild(holder);
    try {
      const doc = new jsPDF({ unit: 'pt', format: 'a4' });
      const margin = 40;
      const width = 515;
      fitToPages(container, (doc.internal.pageSize.getHeight() - 2 * margin) * (container.scrollWidth / width));
      await doc.html(container, {
        // A new object each time: jsPDF keeps the document's canvas in it. (It loads html2canvas itself.)
        html2canvas: {},
        // jsPDF cuts letters that pass the right margin by its own letter widths; the words are placed by `width`.
        margin: [margin, margin / 2, margin, margin],
        autoPaging: 'text',
        width,
        windowWidth: container.scrollWidth,
      });
      doc.save(filename);
    } finally {
      document.body.removeChild(holder);
    }
  };

  const buildDocxChildren = (sections: string[]) => {
    const children: Array<Paragraph | Table> = [];
    sections.forEach((section) => {
      if (!section || !section.trim()) return;
      if (children.length) {
        children.push(new Paragraph({ children: [new PageBreak()] }));
      }
      children.push(...convertHtmlToDocxElements(section));
    });
    return children;
  };


  const generateFullAuditReportPDF = async () => {
    setGenerating(true);

    try {
      if (!hasProfitOrLoss) {
        toast.error('Choose Profit or Loss before exporting.');
        return;
      }
      if (caroProblem) {
        toast.error(caroProblem);
        return;
      }
      const sections = buildFullReportSections();
      if (!sections.length || !resolvedMainPreviewHtml.trim()) {
        toast.error('Main report preview is empty.');
        return;
      }
      const html = sections.join('<div class="page-break"></div>');
      await renderHtmlToPdf(
        html,
        reportFileName('pack', reportData.entityName, reportData.financialYear, 'pdf')
      );
      toast.success('PDF downloaded');
    } catch (error) {
      console.error('Error generating PDF:', error);
      toast.error('Failed to generate PDF');
    } finally {
      setGenerating(false);
    }
  };

  const generateCAROPDF = async () => {
    setGenerating(true);
    
    try {
      if (!includeCaro) {
        toast.error('CARO is not applicable for this engagement.');
        return;
      }
      if (caroProblem) {
        toast.error(caroProblem);
        return;
      }
      const html = resolvedCaroPreviewHtml;
      if (!html.trim()) {
        toast.error('CARO preview is empty.');
        return;
      }
      await renderHtmlToPdf(html, reportFileName('caro', reportData.entityName, reportData.financialYear, 'pdf'));
      toast.success('CARO annexure PDF downloaded');
    } catch (error) {
      console.error('Error generating PDF:', error);
      toast.error('Failed to generate PDF');
    } finally {
      setGenerating(false);
    }
  };

  const generateFullAuditReportWordLegacy = async () => {
    setGenerating(true);

    try {
      // Fetch logo as ArrayBuffer
      const logoResponse = await fetch(caIndiaLogo);
      const logoBuffer = await logoResponse.arrayBuffer();

      const firmName = firmSettings?.firm_name || 'Firm Name';
      const firmAddress = firmSettings?.address || '';

      // Create header with logo (3.5cm x 3.5cm = ~132 points), firm name, and "Chartered Accountants"
      // Logo is positioned floating so it doesn't affect centered text
      const header = new Header({
        children: [
          new Paragraph({
            children: [
              new ImageRun({
                data: logoBuffer,
                transformation: { width: 132, height: 132 },
                type: 'jpg',
                floating: {
                  horizontalPosition: {
                    offset: 0,
                    relative: HorizontalPositionRelativeFrom.MARGIN,
                  },
                  verticalPosition: {
                    offset: 0,
                    relative: VerticalPositionRelativeFrom.PARAGRAPH,
                  },
                  wrap: {
                    type: TextWrappingType.NONE,
                  },
                  behindDocument: false,
                },
              }),
            ],
          }),
          new Paragraph({
            alignment: AlignmentType.CENTER,
            children: [
              new TextRun({ text: firmName, bold: true, size: 28 }),
            ],
          }),
          new Paragraph({
            alignment: AlignmentType.CENTER,
            children: [
              new TextRun({ text: 'Chartered Accountants', italics: true, size: 22 }),
            ],
          }),
          new Paragraph({
            border: {
              bottom: { style: BorderStyle.SINGLE, size: 6, color: '000000' },
            },
            spacing: { after: 200 },
          }),
        ],
      });

      // Create footer with line and address
      const footer = new Footer({
        children: [
          new Paragraph({
            border: {
              top: { style: BorderStyle.SINGLE, size: 6, color: '000000' },
            },
            spacing: { before: 200 },
          }),
          new Paragraph({
            alignment: AlignmentType.CENTER,
            children: [
              new TextRun({ text: firmAddress, size: 18 }),
            ],
          }),
        ],
      });

      // Build document sections
      const children: Paragraph[] = [];

      // Title
      children.push(
        new Paragraph({
          text: "INDEPENDENT AUDITOR'S REPORT",
          heading: HeadingLevel.HEADING_1,
          alignment: AlignmentType.CENTER,
          spacing: { after: 200 },
        })
      );

      children.push(
        new Paragraph({
          children: [new TextRun({ text: `TO THE MEMBERS OF ${reportData.entityName}`, bold: true })],
          spacing: { after: 400 },
        })
      );

      // Report on Audit of Standalone FS
      children.push(
        new Paragraph({
          text: 'Report on the Audit of the Standalone Financial Statements',
          heading: HeadingLevel.HEADING_2,
          spacing: { before: 300, after: 200 },
        })
      );

      // Opinion
      children.push(
        new Paragraph({
          text: 'Opinion',
          heading: HeadingLevel.HEADING_3,
          spacing: { before: 200, after: 100 },
        })
      );

      children.push(
        new Paragraph({
          children: [
            new TextRun(
              `We have audited the accompanying standalone financial statements of ${reportData.entityName} (the "Company"), which comprise the Balance Sheet as at ${reportData.financialYearLabel}, the Statement of Profit and Loss (including Other Comprehensive Income), the Statement of Changes in Equity and the Statement of Cash Flows for the year ended on that date and notes to the financial statements, including a summary of material accounting policies and other explanatory information (hereinafter referred to as the "Standalone Financial Statements").`
            ),
          ],
          spacing: { after: 200 },
        })
      );

      children.push(
        new Paragraph({
          children: [
            new TextRun(
              `In our opinion and to the best of our information and according to the explanations given to us, the aforesaid Standalone Financial Statements give the information required by the Companies Act, 2013 (the "Act") in the manner so required and give a true and fair view in conformity with the Indian Accounting Standards prescribed under section 133 of the Act, ("Ind AS") and other accounting principles generally accepted in India, of the state of affairs of the Company as at ${reportData.financialYearLabel} and its profit, total comprehensive income, changes in equity and its cash flows for the year ended on that date.`
            ),
          ],
          spacing: { after: 200 },
        })
      );

      // Basis for Opinion
      children.push(
        new Paragraph({
          text: 'Basis for Opinion',
          heading: HeadingLevel.HEADING_3,
          spacing: { before: 200, after: 100 },
        })
      );

      children.push(
        new Paragraph({
          children: [
            new TextRun(
              `We conducted our audit of the Standalone Financial Statements in accordance with the Standards on Auditing ("SAs") specified under section 143(10) of the Act. Our responsibilities under those Standards are further described in the Auditor's Responsibilities for the Audit of the Standalone Financial Statements section of our report. We are independent of the Company in accordance with the Code of Ethics issued by the Institute of Chartered Accountants of India ("ICAI") together with the ethical requirements that are relevant to our audit of the Standalone Financial Statements under the provisions of the Act and the Rules made thereunder, and we have fulfilled our other ethical responsibilities in accordance with these requirements and the ICAI's Code of Ethics. We believe that the audit evidence obtained by us is sufficient and appropriate to provide a basis for our audit opinion on the Standalone Financial Statements.`
            ),
          ],
          spacing: { after: 200 },
        })
      );

      // Key Audit Matters
      if (KAM_ENABLED && kams.length > 0) {
        children.push(
          new Paragraph({
            text: 'Key Audit Matters',
            heading: HeadingLevel.HEADING_3,
            spacing: { before: 200, after: 100 },
          })
        );

        children.push(
          new Paragraph({
            children: [
              new TextRun(
                `Key audit matters are those matters that, in our professional judgment, were of most significance in our audit of the Standalone Financial Statements of the current period. These matters were addressed in the context of our audit of the Standalone Financial Statements as a whole, and in forming our opinion thereon, and we do not provide a separate opinion on these matters.`
              ),
            ],
            spacing: { after: 200 },
          })
        );

        kams.forEach((kam, index) => {
          children.push(
            new Paragraph({
              children: [new TextRun({ text: `${index + 1}. ${kam.title}`, bold: true })],
              spacing: { before: 200, after: 100 },
            })
          );
          children.push(
            new Paragraph({
              children: [new TextRun(kam.description)],
              spacing: { after: 100 },
            })
          );
          children.push(
            new Paragraph({
              children: [new TextRun({ text: 'How our audit addressed the matter:', bold: true })],
              spacing: { after: 50 },
            })
          );
          children.push(
            new Paragraph({
              children: [new TextRun(kam.audit_response)],
              spacing: { after: 200 },
            })
          );
        });
      }

      // Signature block
      children.push(
        new Paragraph({
          children: [new TextRun({ text: `For ${reportData.auditorFirmName}`, bold: true })],
          alignment: AlignmentType.RIGHT,
          spacing: { before: 400 },
        })
      );
      children.push(
        new Paragraph({
          children: [new TextRun('Chartered Accountants')],
          alignment: AlignmentType.RIGHT,
        })
      );
      children.push(
        new Paragraph({
          children: [new TextRun(`(Firm's Registration No. ${reportData.auditorFirmRegNo})`)],
          alignment: AlignmentType.RIGHT,
          spacing: { after: 200 },
        })
      );
      children.push(
        new Paragraph({
          children: [new TextRun({ text: reportData.auditorName, bold: true })],
          alignment: AlignmentType.RIGHT,
        })
      );
      children.push(
        new Paragraph({
          children: [new TextRun('Partner')],
          alignment: AlignmentType.RIGHT,
        })
      );
      children.push(
        new Paragraph({
          children: [new TextRun(`(Membership No. ${reportData.auditorMembershipNo})`)],
          alignment: AlignmentType.RIGHT,
        })
      );
      children.push(
        new Paragraph({
          children: [new TextRun(`UDIN: ${reportData.auditorUDIN}`)],
          alignment: AlignmentType.RIGHT,
          spacing: { after: 200 },
        })
      );
      children.push(
        new Paragraph({
          children: [new TextRun(`Place: ${reportData.auditorCity}`)],
          alignment: AlignmentType.RIGHT,
        })
      );
      children.push(
        new Paragraph({
          children: [new TextRun(`Date: ${reportData.reportDate}`)],
          alignment: AlignmentType.RIGHT,
        })
      );

      // Page break before Annexure A
      children.push(new Paragraph({ children: [new PageBreak()] }));

      // Annexure A - IFCFR
      children.push(
        new Paragraph({
          text: "ANNEXURE 'A' TO THE INDEPENDENT AUDITOR'S REPORT",
          heading: HeadingLevel.HEADING_1,
          alignment: AlignmentType.CENTER,
          spacing: { after: 200 },
        })
      );

      children.push(
        new Paragraph({
          children: [
            new TextRun(
              `Report on the Internal Financial Controls with reference to Standalone Financial Statements under Clause (i) of sub-section 3 of Section 143 of the Companies Act, 2013 (the "Act")`
            ),
          ],
          spacing: { after: 300 },
        })
      );

      children.push(
        new Paragraph({
          children: [
            new TextRun(
              `We have audited the internal financial controls with reference to Standalone Financial Statements of ${reportData.entityName} (the "Company") as of ${reportData.financialYearLabel} in conjunction with our audit of the Standalone Financial Statements of the Company for the year ended on that date.`
            ),
          ],
          spacing: { after: 200 },
        })
      );

      // IFCFR signature
      children.push(
        new Paragraph({
          children: [new TextRun({ text: `For ${reportData.auditorFirmName}`, bold: true })],
          alignment: AlignmentType.RIGHT,
          spacing: { before: 400 },
        })
      );
      children.push(
        new Paragraph({
          children: [new TextRun('Chartered Accountants')],
          alignment: AlignmentType.RIGHT,
        })
      );
      children.push(
        new Paragraph({
          children: [new TextRun(`(Firm's Registration No. ${reportData.auditorFirmRegNo})`)],
          alignment: AlignmentType.RIGHT,
          spacing: { after: 200 },
        })
      );
      children.push(
        new Paragraph({
          children: [new TextRun({ text: reportData.auditorName, bold: true })],
          alignment: AlignmentType.RIGHT,
        })
      );
      children.push(
        new Paragraph({
          children: [new TextRun('Partner')],
          alignment: AlignmentType.RIGHT,
        })
      );
      children.push(
        new Paragraph({
          children: [new TextRun(`(Membership No. ${reportData.auditorMembershipNo})`)],
          alignment: AlignmentType.RIGHT,
        })
      );
      children.push(
        new Paragraph({
          children: [new TextRun(`UDIN: ${reportData.auditorUDIN}`)],
          alignment: AlignmentType.RIGHT,
          spacing: { after: 200 },
        })
      );
      children.push(
        new Paragraph({
          children: [new TextRun(`Place: ${reportData.auditorCity}`)],
          alignment: AlignmentType.RIGHT,
        })
      );
      children.push(
        new Paragraph({
          children: [new TextRun(`Date: ${reportData.reportDate}`)],
          alignment: AlignmentType.RIGHT,
        })
      );

      // Page break before Annexure B (CARO)
      children.push(new Paragraph({ children: [new PageBreak()] }));

      // Annexure B - CARO
      children.push(
        new Paragraph({
          text: "ANNEXURE 'B' TO THE INDEPENDENT AUDITOR'S REPORT",
          heading: HeadingLevel.HEADING_1,
          alignment: AlignmentType.CENTER,
          spacing: { after: 200 },
        })
      );

      children.push(
        new Paragraph({
          children: [
            new TextRun(
              `(Referred to in paragraph 2 under 'Report on Other Legal and Regulatory Requirements' section of our report to the Members of ${reportData.entityName} of even date)`
            ),
          ],
          spacing: { after: 200 },
        })
      );

      children.push(
        new Paragraph({
          children: [
            new TextRun(
              `To the best of our information and according to the explanations provided to us by the Company and the books of account and records examined by us in the normal course of audit, we state that:`
            ),
          ],
          spacing: { after: 300 },
        })
      );

      // CARO clauses - Group by parent clause prefix
      const getParentClauseId = (clauseId: string): string => {
        const match = clauseId.match(/^3\(([ivx]+)\)/i);
        return match ? `3(${match[1]})` : clauseId;
      };

      const parentClauseIds = [
        '3(i)', '3(ii)', '3(iii)', '3(iv)', '3(v)', '3(vi)', '3(vii)', '3(viii)',
        '3(ix)', '3(x)', '3(xi)', '3(xii)', '3(xiii)', '3(xiv)', '3(xv)', '3(xvi)',
        '3(xvii)', '3(xviii)', '3(xix)', '3(xx)', '3(xxi)',
      ];

      const romanNumerals = [
        'i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'ix', 'x',
        'xi', 'xii', 'xiii', 'xiv', 'xv', 'xvi', 'xvii', 'xviii', 'xix', 'xx', 'xxi',
      ];

      parentClauseIds.forEach((parentClauseId, index) => {
        const romanNumeral = romanNumerals[index] || `${index + 1}`;
        
        // Find all sub-clauses that belong to this parent
        const subClauses = clauses.filter(c => 
          c.clause_id.startsWith(parentClauseId) && c.clause_id.length > parentClauseId.length
        );
        
        // Find the parent clause for title, or use first sub-clause
        const parentClause = clauses.find(c => c.clause_id === parentClauseId);
        const firstSubClause = subClauses[0];
        const clauseTitle = parentClause?.clause_title || 
          firstSubClause?.clause_title?.split(' - ')[0] || 
          `Clause ${parentClauseId}`;

        children.push(
          new Paragraph({
            children: [
              new TextRun({
                text: `${romanNumeral}. ${clauseTitle}`,
                bold: true,
              }),
            ],
            spacing: { before: 200, after: 100 },
          })
        );

        // Collect all responses for sub-clauses
        const subClauseResponses = subClauses
          .map(sc => {
            const response = responses.find(r => r.clause_id === sc.clause_id);
            return { clause: sc, response };
          })
          .filter(item => item.response);

        // Also check for direct parent clause response
        const directResponse = responses.find(r => r.clause_id === parentClauseId);

        if (directResponse) {
          // Direct response for parent clause
          let responseText = 'Response pending.';
          if (!directResponse.is_applicable && directResponse.na_reason) {
            responseText = directResponse.na_reason;
          } else if (directResponse.conclusion_text) {
            responseText = directResponse.conclusion_text;
          }
          children.push(
            new Paragraph({
              children: [new TextRun(responseText)],
              spacing: { after: 150 },
            })
          );
        } else if (subClauseResponses.length > 0) {
          // Combine sub-clause responses
          subClauseResponses.forEach(({ clause, response }) => {
            if (!response) return;
            
            // Extract sub-clause suffix (e.g., "(a)(A)" from "3(i)(a)(A)")
            const suffix = clause.clause_id.replace(parentClauseId, '');
            
            let responseText = 'Response pending.';
            if (!response.is_applicable && response.na_reason) {
              responseText = response.na_reason;
            } else if (response.conclusion_text) {
              responseText = response.conclusion_text;
            }
            
            children.push(
              new Paragraph({
                children: [
                  new TextRun({ text: `${suffix} `, bold: true }),
                  new TextRun(responseText),
                ],
                spacing: { after: 100 },
              })
            );
          });
        } else {
          // No responses at all
          children.push(
            new Paragraph({
              children: [new TextRun('Response not completed.')],
              spacing: { after: 150 },
            })
          );
        }
      });

      // CARO Signature
      children.push(
        new Paragraph({
          children: [new TextRun({ text: `For ${reportData.auditorFirmName}`, bold: true })],
          alignment: AlignmentType.RIGHT,
          spacing: { before: 400 },
        })
      );
      children.push(
        new Paragraph({
          children: [new TextRun('Chartered Accountants')],
          alignment: AlignmentType.RIGHT,
        })
      );
      children.push(
        new Paragraph({
          children: [new TextRun(`(Firm's Registration No. ${reportData.auditorFirmRegNo})`)],
          alignment: AlignmentType.RIGHT,
          spacing: { after: 200 },
        })
      );
      children.push(
        new Paragraph({
          children: [new TextRun({ text: reportData.auditorName, bold: true })],
          alignment: AlignmentType.RIGHT,
        })
      );
      children.push(
        new Paragraph({
          children: [new TextRun('Partner')],
          alignment: AlignmentType.RIGHT,
        })
      );
      children.push(
        new Paragraph({
          children: [new TextRun(`(Membership No. ${reportData.auditorMembershipNo})`)],
          alignment: AlignmentType.RIGHT,
        })
      );
      children.push(
        new Paragraph({
          children: [new TextRun(`UDIN: ${reportData.auditorUDIN}`)],
          alignment: AlignmentType.RIGHT,
          spacing: { after: 200 },
        })
      );
      children.push(
        new Paragraph({
          children: [new TextRun(`Place: ${reportData.auditorCity}`)],
          alignment: AlignmentType.RIGHT,
        })
      );
      children.push(
        new Paragraph({
          children: [new TextRun(`Date: ${reportData.reportDate}`)],
          alignment: AlignmentType.RIGHT,
        })
      );

      const doc = new Document({
        sections: [
          {
            headers: { default: header },
            footers: { default: footer },
            children,
          },
        ],
      });

      const blob = await Packer.toBlob(doc);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `Audit_Report_${reportData.entityName.replace(/\s+/g, '_')}_FY${reportData.financialYear}.docx`;
      link.click();
      URL.revokeObjectURL(url);

      toast.success('Word file downloaded');
    } catch (error) {
      console.error('Error generating Word document:', error);
      toast.error('Failed to generate Word document');
    } finally {
      setGenerating(false);
    }
  };

  const generateMainReportPDF = async () => {
    setGenerating(true);

    try {
      if (!hasProfitOrLoss) {
        toast.error('Choose Profit or Loss before exporting.');
        return;
      }
      const html = resolvedMainPreviewHtml;
      if (!html.trim()) {
        toast.error('Main report preview is empty.');
        return;
      }
      await renderHtmlToPdf(
        html,
        reportFileName('main', reportData.entityName, reportData.financialYear, 'pdf')
      );
      toast.success('Main report PDF downloaded');
    } catch (error) {
      console.error('Error generating PDF:', error);
      toast.error('Failed to generate PDF');
    } finally {
      setGenerating(false);
    }
  };

  const generateFullAuditReportWord = async () => {
    setGenerating(true);

    try {
      if (!hasProfitOrLoss) {
        toast.error('Choose Profit or Loss before exporting.');
        return;
      }
      if (caroProblem) {
        toast.error(caroProblem);
        return;
      }
      const sections = buildFullReportSections();
      if (!sections.length || !resolvedMainPreviewHtml.trim()) {
        toast.error('Main report preview is empty.');
        return;
      }
      const logoResponse = await fetch(caIndiaLogo);
      const logoBuffer = await logoResponse.arrayBuffer();

      const firmName = firmSettings?.firm_name || 'Firm Name';
      const firmAddress = firmSettings?.address || '';

      const header = new Header({
        children: [
          new Paragraph({
            children: [
              new ImageRun({
                data: logoBuffer,
                // ca-india-logo.jpg is 1920 x 1357 px: the height follows the width so the mark is not stretched.
                transformation: { width: 132, height: Math.round((132 * 1357) / 1920) },
                type: 'jpg',
                floating: {
                  horizontalPosition: {
                    offset: 0,
                    relative: HorizontalPositionRelativeFrom.MARGIN,
                  },
                  verticalPosition: {
                    offset: 0,
                    relative: VerticalPositionRelativeFrom.PARAGRAPH,
                  },
                  wrap: {
                    type: TextWrappingType.NONE,
                  },
                  behindDocument: false,
                },
              }),
            ],
          }),
          new Paragraph({
            alignment: AlignmentType.CENTER,
            children: [new TextRun({ text: firmName, bold: true, size: 28 })],
          }),
          new Paragraph({
            alignment: AlignmentType.CENTER,
            children: [new TextRun({ text: 'Chartered Accountants', italics: true, size: 22 })],
          }),
          new Paragraph({
            border: {
              bottom: { style: BorderStyle.SINGLE, size: 6, color: '000000' },
            },
            spacing: { after: 200 },
          }),
        ],
      });

      const footer = new Footer({
        children: [
          new Paragraph({
            border: {
              top: { style: BorderStyle.SINGLE, size: 6, color: '000000' },
            },
            spacing: { before: 200 },
          }),
          new Paragraph({
            alignment: AlignmentType.CENTER,
            children: [new TextRun({ text: firmAddress, size: 18 })],
          }),
        ],
      });

      const children = buildDocxChildren(sections);

      const doc = new Document({
        sections: [
          {
            properties: {},
            headers: { default: header },
            footers: { default: footer },
            children,
          },
        ],
      });

      const blob = await Packer.toBlob(doc);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = reportFileName('pack', reportData.entityName, reportData.financialYear, 'docx');
      link.click();
      URL.revokeObjectURL(url);

      toast.success('Word file downloaded');
    } catch (error) {
      console.error('Error generating Word document:', error);
      toast.error('Failed to generate Word document');
    } finally {
      setGenerating(false);
    }
  };

  const caroLetter = setup.caro_annexure_letter || 'A';
  const ifcLetter = setup.ifc_annexure_letter || 'B';
  const hasPartner = Boolean(signingPartner);
  const hasDateAndPlace = Boolean((setup as any).report_date && (setup as any).report_city);
  const hasUdin = Boolean((setup as any).udin);
  const mainReady = Boolean(resolvedMainPreviewHtml.trim());
  const savedPreview = {
    main: Boolean(mainPreviewDoc?.content_html?.trim()),
    ifc: Boolean(ifcPreviewDoc?.content_html?.trim()),
    caro: Boolean(savedCaroPreviewHtml),
  };
  // The IFC report counts as written once a saved preview exists or any of its saved sections has text.
  const hasText = (value?: string | null) =>
    Boolean(value && value.replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').trim());
  const ifcWritten =
    savedPreview.ifc ||
    Boolean(
      ifcContent &&
        [
          ifcContent.opinion_paragraph,
          ifcContent.basis_for_opinion,
          ifcContent.management_responsibility_section,
          ifcContent.auditor_responsibility_section,
          ifcContent.ifc_meaning_section,
          ifcContent.inherent_limitations_section,
        ].some(hasText)
    );

  type CheckLine = { key: string; ok: boolean; optional?: boolean; label: string; detail: string; href?: string; linkText?: string };
  const checks: CheckLine[] = [
    {
      key: 'result',
      ok: hasProfitOrLoss,
      label: 'Result for the year',
      detail: hasProfitOrLoss
        ? `Company made a ${setup.company_profit_or_loss === 'loss' ? 'loss' : 'profit'}`
        : 'Choose profit or loss before you download',
      href: '#/audit-report?tab=main-report',
      linkText: 'Choose',
    },
    {
      key: 'main',
      ok: mainReady,
      label: 'Main report',
      detail: mainReady ? 'Ready' : 'The main report is empty',
      href: '#/audit-report?tab=main-report',
      linkText: 'Open',
    },
  ];
  if (includeIfc && !ifcLoading) {
    checks.push({
      key: 'ifc',
      ok: ifcWritten,
      label: 'IFC report',
      detail: ifcWritten ? 'Ready' : 'Not written yet',
      href: '#/audit-report?tab=ifc',
      linkText: 'Open IFC',
    });
  }
  if (includeCaro) {
    checks.push({
      key: 'caro',
      ok: !caroProblem && caroTotal > 0 && caroDone === caroTotal,
      label: 'CARO rows',
      detail: caroProblem || (caroFromTool && !caro.toolAnswered
        ? 'Nothing answered yet in the Reporting Tool'
        : `${caroDone} of ${caroTotal} done in the ${caroFromTool ? 'Reporting Tool' : 'Questionnaire'}`),
      href: '#/audit-report?tab=caro',
      linkText: 'Open CARO',
    });
  }
  checks.push(
    {
      key: 'partner',
      ok: hasPartner,
      label: 'Signing partner',
      detail: hasPartner ? String(signingPartner?.name ?? '') : 'Not chosen yet',
      href: '#/audit-report?tab=setup',
      linkText: 'Open Setup',
    },
    {
      key: 'date-place',
      ok: hasDateAndPlace,
      label: 'Report date and place',
      detail: hasDateAndPlace
        ? `${(setup as any).report_city}, ${longDateFromIso((setup as any).report_date) ?? (setup as any).report_date}`
        : 'Add the report date and the place of signing',
      href: '#/audit-report?tab=setup',
      linkText: 'Open Setup',
    },
    {
      key: 'udin',
      ok: hasUdin,
      optional: true,
      label: 'UDIN (optional)',
      detail: hasUdin ? String((setup as any).udin) : 'Not added. You can download without it.',
      href: '#/audit-report?tab=setup',
      linkText: 'Open Setup',
    },
  );

  // The line under the checklist follows the checklist: green only when every line is done or optional.
  const checklistDone = checks.every((line) => line.ok || line.optional);

  const linkClass =
    'rounded-sm text-[13px] font-medium text-primary underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-primary motion-reduce:transition-none';
  const savedNote = (saved: boolean) =>
    saved ? <span className="text-xs text-subtle"> · Uses the saved preview</span> : null;

  return (
    <div className="grid min-h-0 flex-1 content-start items-start gap-4 overflow-y-auto pb-1 scrollbar-thin xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
      <Panel>
        <PanelHeader
          icon={FileCheck}
          tone="success"
          title="Before you download"
          subtitle="Check the report is ready"
          actions={<StatusChip status={setup.report_status} locked={Boolean(setup.locked)} />}
        />
        <PanelBody className="space-y-3">
          <ul className="divide-y divide-border" aria-label="Report checklist">
            {checks.map((line) => {
              const open = !line.ok && !line.optional;
              return (
                <li key={line.key} className="flex items-start gap-3 py-2.5">
                  {line.ok ? (
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" role="img" aria-label="Done" />
                  ) : open ? (
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" role="img" aria-label="Needs attention" />
                  ) : (
                    <Circle className="mt-0.5 h-4 w-4 shrink-0 text-subtle" role="img" aria-label="Optional" />
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-foreground">{line.label}</p>
                    <p className="break-words text-[13px] text-muted-foreground">{line.detail}</p>
                  </div>
                  {!line.ok && line.href && (
                    <a href={line.href} className={linkClass} aria-label={`${line.linkText}: ${line.label}`}>
                      {line.linkText}
                    </a>
                  )}
                </li>
              );
            })}
          </ul>

          {hasProfitOrLoss && (
            checklistDone ? (
              <Alert className="border-success">
                <CheckCircle2 className="h-4 w-4 text-success" />
                <AlertDescription>You can now download the report.</AlertDescription>
              </Alert>
            ) : (
              <Alert className="border-warning">
                <AlertTriangle className="h-4 w-4 text-warning" />
                <AlertDescription>You can download now, but some items above are not finished.</AlertDescription>
              </Alert>
            )
          )}

          {/* T-141: the report as signed (with its UDIN) and its support, kept in the Evidence Vault. */}
          <EvidenceLinksField
            place={auditReportPlace(engagementId)}
            engagementId={engagementId}
            readOnly={evidenceReadOnly}
            label="Signed report and support"
            dialogTitle="Attach the signed audit report and its support"
            className="border-t pt-3"
          />
        </PanelBody>
      </Panel>

      <Panel>
        <PanelHeader
          icon={Download}
          tone="primary"
          title="Download"
          subtitle="Save the report to your computer"
        />
        <PanelBody className="space-y-4">
          <section aria-labelledby="export-pack-title" className="space-y-3 rounded-[10px] border border-primary/40 bg-card p-4">
            <div className="flex items-start gap-3">
              <FileText className="mt-0.5 h-6 w-6 shrink-0 text-primary" aria-hidden="true" />
              <div className="min-w-0">
                <h3 id="export-pack-title" className="text-sm font-semibold">Full report pack</h3>
                <p className="text-[13px] text-muted-foreground">One file with these parts:</p>
              </div>
            </div>
            <ul className="space-y-0.5 text-[13px] text-muted-foreground">
              <li>Main report{savedNote(savedPreview.main)}</li>
              {includeIfc && <li>IFC report, Annexure {ifcLetter}{savedNote(savedPreview.ifc)}</li>}
              {includeCaro && <li>CARO, Annexure {caroLetter}{savedNote(savedPreview.caro)}</li>}
            </ul>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="outline" className="gap-2" onClick={generateFullAuditReportWord} disabled={generating}>
                <WordIcon className="h-4 w-4" />
                {generating ? 'Generating...' : 'Download Word'}
              </Button>
              <Button size="sm" className="gap-2" onClick={generateFullAuditReportPDF} disabled={generating}>
                <FileDown className="h-4 w-4" aria-hidden="true" />
                {generating ? 'Generating...' : 'Download PDF'}
              </Button>
            </div>
            <p className="text-xs text-subtle">Word has the firm letterhead and can be edited. PDF is ready to share.</p>
          </section>

          <div className="divide-y divide-border rounded-[10px] border">
            <div className="flex flex-wrap items-center gap-3 px-4 py-3">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-foreground">Main report only</p>
                <p className="text-[13px] text-muted-foreground">
                  Independent Auditor's Report{savedNote(savedPreview.main)}
                </p>
              </div>
              <Button size="sm" variant="outline" className="gap-2" onClick={generateMainReportPDF} disabled={generating}>
                <Download className="h-4 w-4" />
                {generating ? 'Generating...' : 'Download main report PDF'}
              </Button>
            </div>
            <div className="flex flex-wrap items-center gap-3 px-4 py-3">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-foreground">CARO only</p>
                <p className="text-[13px] text-muted-foreground">
                  {includeCaro ? (
                    <>Annexure {caroLetter}{savedNote(savedPreview.caro)}</>
                  ) : (
                    'CARO does not apply to this company.'
                  )}
                </p>
              </div>
              <Button size="sm" variant="outline" className="gap-2" onClick={generateCAROPDF} disabled={generating || !includeCaro}>
                <Download className="h-4 w-4" />
                {generating ? 'Generating...' : 'Download CARO PDF'}
              </Button>
            </div>
          </div>
        </PanelBody>
      </Panel>
    </div>
  );
}
