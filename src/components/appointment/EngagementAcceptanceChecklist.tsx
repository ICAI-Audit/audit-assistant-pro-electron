import { useEffect, useMemo, useRef, useState } from 'react';
import { formatDisplayDate } from '@/utils/displayDate.js';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { EmptyUploads, HeaderActions, Panel, PanelFooter, PanelHeader } from '@/components/vera/layout';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { useEngagement } from '@/contexts/EngagementContext';
import { useEvidenceFiles, EvidenceFile } from '@/hooks/useEvidenceFiles';
import { useTeamMembers } from '@/hooks/useTeamMembers';
import { useEngagementRecord } from '@/hooks/useEngagementRecord';
import { announceAcceptanceDecisionSaved } from '@/hooks/useAcceptanceDecision';
import { Building2, Check, ChevronDown, ClipboardCheck, Eye, FileDown, Pencil, Plus, Save, Shield, Trash2, UploadCloud, X } from 'lucide-react';
import { toast } from 'sonner';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { Document, HeightRule, Packer, Paragraph, Table, TableCell, TableRow, TextRun, WidthType } from 'docx';

const CHECKLIST_CRITERIA = [
  'The reputation of the company and its management',
  'The effectiveness of its Board (Capabilities and track record of management)',
  "The background and experience of the client's financial reporting personnel",
  'Any incentives or inclinations for management to manipulate reported results',
  'Any significant transactions structured to achieve revenue recognition',
  'Any unusually aggressive or creative accounting (Any evidence of lack of integrity/ethics, poor control environment)',
  'Any transactions that are complex, unusual, or difficult to evaluate',
  'Any estimates that involve uncertainty or subjective judgments which cannot be addressed',
  'Any transactions with related parties that are not part of the consolidated group',
  'Any indications that the company might be in financial difficulty (Review financial condition, consider inherent risks for client and its industry)',
  'A lack of required expertise for the engagement team',
  'Are we independent and can we conduct the audit in accordance with ethical requirements',
  'Does our Firm/Engagement Team has the necessary expertise and capability to execute the said engagement and that too within stipulated time period',
];

const RESPONSE_OPTIONS = ['Yes', 'No', 'NA'];
const CHECKLIST_VERSION = 3;

type ChecklistItem = {
  id: string;
  criteria: string;
  response: string;
  remarks: string;
  isCustom: boolean;
};

type DecisionOutcome = 'accept' | 'reject' | '';

type ChecklistFormState = {
  clientName: string;
  engagementType: string;
  engagementPeriod: string;
  preparedBy: string;
  reviewedBy: string;
  items: ChecklistItem[];
  decision: DecisionOutcome;
  acceptRemarks: string;
  rejectRemarks: string;
};

const getEngagementTypeLabel = (type?: string) => {
  switch (type) {
    case 'statutory':
      return 'Statutory Audit';
    case 'internal':
      return 'Internal Audit';
    case 'tax':
      return 'Tax Audit';
    case 'limited_review':
      return 'Limited Review';
    default:
      return type || 'Statutory Audit';
  }
};

const buildEngagementPeriod = (financialYear?: string) => {
  if (!financialYear) return 'for the financial year ____';
  const trimmed = financialYear.trim();
  if (!trimmed) return 'for the financial year ____';
  return `for the financial year ${trimmed}`;
};

const buildDefaultItems = () =>
  CHECKLIST_CRITERIA.map((criteria, index) => ({
    id: `base-${index + 1}`,
    criteria,
    response: '',
    remarks: '',
    isCustom: false,
  }));

const normalizeDecision = (value?: string): DecisionOutcome => {
  if (!value) return '';
  const normalized = value.toLowerCase();
  if (normalized.includes('reject') || normalized.includes('not accept')) return 'reject';
  if (normalized.includes('accept')) return 'accept';
  return '';
};

const getDecisionLabel = (value: DecisionOutcome) => {
  if (value === 'accept') return 'Accept';
  if (value === 'reject') return 'Reject';
  return '';
};

export function EngagementAcceptanceChecklist() {
  const { currentEngagement } = useEngagement();
  const { files, uploadFile, deleteFile, getFileUrl } = useEvidenceFiles(currentEngagement?.id);
  const { members: teamMembers } = useTeamMembers(currentEngagement?.id);
  const signedChecklistInputRef = useRef<HTMLInputElement>(null);
  const [showPreview, setShowPreview] = useState(false);
  const [newCriteria, setNewCriteria] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingValue, setEditingValue] = useState('');
  const [isEditing, setIsEditing] = useState(true);

  const defaultState = useMemo<ChecklistFormState>(() => ({
    clientName: currentEngagement?.client_name || '',
    engagementType: getEngagementTypeLabel(currentEngagement?.engagement_type),
    engagementPeriod: buildEngagementPeriod(currentEngagement?.financial_year),
    preparedBy: '',
    reviewedBy: '',
    items: buildDefaultItems(),
    decision: '',
    acceptRemarks: '',
    rejectRemarks: '',
  }), [currentEngagement?.client_name, currentEngagement?.engagement_type, currentEngagement?.financial_year]);

  const [formState, setFormState] = useState<ChecklistFormState>(defaultState);

  // DB-29: kept in engagement_records; the old localStorage key is moved there once.
  const storageKey = currentEngagement?.id
    ? `engagement_acceptance_checklist_${currentEngagement.id}`
    : null;
  const checklistRecord = useEngagementRecord<ChecklistFormState & { version?: number }>(
    currentEngagement?.id,
    'acceptance_checklist',
    { legacyStorageKey: storageKey },
  );

  useEffect(() => {
    setIsEditing(true);
    setEditingId(null);
    setEditingValue('');
  }, [currentEngagement?.id]);

  useEffect(() => {
    if (!storageKey) return;
    if (!checklistRecord.loaded) return;
    const stored = checklistRecord.value;
    if (stored) {
      try {
        const parsed = stored;
        const parsedVersion = typeof parsed.version === 'number' ? parsed.version : 1;
        const normalizedDecision = normalizeDecision(parsed.decision);
        const legacyRemarks = typeof (parsed as any).remarks === 'string' ? (parsed as any).remarks : '';
        const acceptRemarks =
          typeof parsed.acceptRemarks === 'string'
            ? parsed.acceptRemarks
            : normalizedDecision === 'accept'
              ? legacyRemarks
              : '';
        const rejectRemarks =
          typeof parsed.rejectRemarks === 'string'
            ? parsed.rejectRemarks
            : normalizedDecision === 'reject'
              ? legacyRemarks
              : legacyRemarks;
        let items = Array.isArray(parsed.items) && parsed.items.length > 0
          ? parsed.items.map((item, idx) => ({
              id: item.id || `custom-${idx + 1}`,
              criteria: item.criteria || '',
              response: item.response || '',
              remarks: item.remarks || '',
              isCustom: Boolean(item.isCustom),
            }))
          : Array.isArray((parsed as any).responses)
            ? buildDefaultItems().map((item, idx) => ({
                ...item,
                response: (parsed as any).responses[idx] || '',
              }))
            : defaultState.items;

        const baseItems = buildDefaultItems();
        const baseIds = new Set(baseItems.map((item) => item.id));
        const existingBaseIds = new Set(
          items.filter((item) => baseIds.has(item.id)).map((item) => item.id)
        );
        const isMissingBase = baseItems.some((item) => !existingBaseIds.has(item.id));

        if (parsedVersion < CHECKLIST_VERSION || isMissingBase) {
          const baseItemMap = new Map(
            items
              .filter((item) => baseIds.has(item.id))
              .map((item) => [item.id, { ...item, isCustom: false }])
          );
          const customItems = items.filter((item) => !baseIds.has(item.id));
          items = [
            ...baseItems.map((item) => baseItemMap.get(item.id) ?? item),
            ...customItems,
          ];
        }

        const resolvedState = {
          ...defaultState,
          ...parsed,
          decision:
            parsed.decision === 'accept' || parsed.decision === 'reject'
              ? parsed.decision
              : normalizedDecision,
          acceptRemarks,
          rejectRemarks,
          preparedBy: parsed.preparedBy || '',
          reviewedBy: parsed.reviewedBy || '',
          items,
        };
        setFormState(resolvedState);
        return;
      } catch (error) {
        console.warn('Unable to parse saved checklist data', error);
      }
    }
    setFormState(defaultState);
  }, [defaultState, storageKey, checklistRecord.loaded, checklistRecord.value]);

  const persistChecklist = async (value: ChecklistFormState) => {
    if (!storageKey) return false;
    return checklistRecord.save({ version: CHECKLIST_VERSION, ...value });
  };

  const signedChecklistFiles = files.filter(
    (file) => file.file_type === 'engagement_acceptance_checklist_signed'
  );

  const openFilePreview = async (file: EvidenceFile) => {
    const url = await getFileUrl(file);
    if (url) {
      window.open(url, '_blank', 'noopener,noreferrer');
    } else {
      toast.error('Unable to preview this file.');
    }
  };

  const renderFileList = (items: EvidenceFile[]) => {
    if (items.length === 0) {
      return <EmptyUploads formats="Supported formats: PDF, JPG/JPEG, PNG" />;
    }

    return (
      <div className="space-y-2">
        {items.map((item) => (
          <div
            key={item.id}
            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2"
          >
            <div className="min-w-0">
              <p className="text-sm font-medium text-foreground truncate">{item.name}</p>
              <p className="text-xs text-muted-foreground">
                {formatDisplayDate(item.created_at)}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Button size="sm" variant="outline" onClick={() => openFilePreview(item)}>
                <Eye className="h-4 w-4 mr-2" />
                View
              </Button>
              <Button size="sm" variant="destructive" onClick={() => deleteFile(item)}>
                <Trash2 className="h-4 w-4 mr-2" />
                Delete
              </Button>
            </div>
          </div>
        ))}
      </div>
    );
  };

  const updateResponse = (index: number, value: string) => {
    if (!isEditing) return;
    setFormState((prev) => {
      const next = [...prev.items];
      next[index] = { ...next[index], response: value };
      return { ...prev, items: next };
    });
  };

  const updateRemarks = (index: number, value: string) => {
    if (!isEditing) return;
    setFormState((prev) => {
      const next = [...prev.items];
      next[index] = { ...next[index], remarks: value };
      return { ...prev, items: next };
    });
  };

  const handleAddCriteria = () => {
    if (!isEditing) return;
    const trimmed = newCriteria.trim();
    if (!trimmed) return;
    setFormState((prev) => ({
      ...prev,
      items: [
        ...prev.items,
        {
          id: `custom-${Date.now()}`,
          criteria: trimmed,
          response: '',
          remarks: '',
          isCustom: true,
        },
      ],
    }));
    setNewCriteria('');
  };

  const startEditCriteria = (item: ChecklistItem) => {
    if (!isEditing || !item.isCustom) return;
    setEditingId(item.id);
    setEditingValue(item.criteria);
  };

  const cancelEditCriteria = () => {
    setEditingId(null);
    setEditingValue('');
  };

  const saveEditCriteria = (index: number) => {
    if (!isEditing) return;
    const trimmed = editingValue.trim();
    if (!trimmed) return;
    setFormState((prev) => {
      const next = [...prev.items];
      next[index] = { ...next[index], criteria: trimmed };
      return { ...prev, items: next };
    });
    cancelEditCriteria();
  };

  const deleteCriteria = (id: string) => {
    if (!isEditing) return;
    setFormState((prev) => ({
      ...prev,
      items: prev.items.filter((item) => item.id !== id),
    }));
    if (editingId === id) {
      cancelEditCriteria();
    }
  };

  const handleSaveChecklist = async () => {
    if (!storageKey) {
      toast.error('Select an engagement before saving.');
      return;
    }
    const snapshot: ChecklistFormState = {
      ...formState,
      items: formState.items.map((item) => ({ ...item })),
    };
    if (!(await persistChecklist(snapshot))) {
      toast.error('Checklist could not be saved. Please try again.');
      return;
    }
    toast.success('Checklist saved');
    if (currentEngagement?.id) announceAcceptanceDecisionSaved(currentEngagement.id);
    setIsEditing(false);
    cancelEditCriteria();
  };

  const handleEditChecklist = () => {
    setIsEditing(true);
  };

  const handleResetChecklist = () => {
    setFormState((prev) => ({
      ...prev,
      clientName: defaultState.clientName,
      engagementType: defaultState.engagementType,
      engagementPeriod: defaultState.engagementPeriod,
      preparedBy: '',
      reviewedBy: '',
      decision: '',
      acceptRemarks: '',
      rejectRemarks: '',
      items: prev.items.map((item) => ({
        ...item,
        response: '',
        remarks: '',
      })),
    }));
    setNewCriteria('');
    cancelEditCriteria();
  };

  const handleSignedChecklistUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const selected = Array.from(event.target.files || []);
    if (selected.length === 0) return;

    const validExtensions = ['pdf', 'jpg', 'jpeg', 'png'];
    const invalidFiles = selected.filter((file) => {
      const extension = file.name.split('.').pop()?.toLowerCase();
      return !extension || !validExtensions.includes(extension);
    });

    if (invalidFiles.length) {
      toast.error('Invalid file format. Only PDF, JPG, JPEG, or PNG files are allowed.');
    }

    for (const file of selected) {
      const extension = file.name.split('.').pop()?.toLowerCase();
      if (!extension || !validExtensions.includes(extension)) {
        continue;
      }
      await uploadFile(file, {
        name: file.name,
        file_type: 'engagement_acceptance_checklist_signed',
      });
    }

    event.target.value = '';
  };

  const handleExportWord = async () => {
    const topRows = [
      ['Topic', 'Engagement Acceptance/ Continuation Decision Checklist'],
      ['Client Name', formState.clientName],
      ['Engagement Type', formState.engagementType],
      ['Eng Period', formState.engagementPeriod],
      ['Prepared By', formState.preparedBy],
      ['Reviewed By', formState.reviewedBy],
    ];

    const makeCell = (text: string, bold = false) =>
      new TableCell({
        children: [
          new Paragraph({
            children: [new TextRun({ text: text || '', bold })],
          }),
        ],
      });

    const topTable = new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      rows: topRows.map((row, idx) =>
        new TableRow({
          children: row.map((cell, cellIdx) => makeCell(cell, idx === 0 || cellIdx === 0)),
        })
      ),
    });

    const riskTable = new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      rows: [
        new TableRow({
          children: [
            makeCell('Does the Firm/ engagement team have reasons to have concerns about', true),
            makeCell('Response', true),
            makeCell('Remarks', true),
          ],
        }),
        ...formState.items.map((item, idx) =>
          new TableRow({
            children: [
              makeCell(`${idx + 1}. ${item.criteria}`),
              makeCell(item.response || ''),
              makeCell(item.remarks || ''),
            ],
          })
        ),
      ],
    });

    const decisionLabel = getDecisionLabel(formState.decision);
    const remarksLabel =
      formState.decision === 'accept'
        ? 'Remarks for accepting'
        : formState.decision === 'reject'
          ? 'Remarks for not accepting'
          : '';
    const remarksValue =
      formState.decision === 'accept'
        ? formState.acceptRemarks
        : formState.decision === 'reject'
          ? formState.rejectRemarks
          : '';

    const doc = new Document({
      sections: [
        {
          children: [
            topTable,
            new Paragraph(''),
            new Paragraph({
              children: [new TextRun({ text: 'Client/Engagement Acceptance Decision Checklist', bold: true })],
            }),
            new Paragraph(''),
            new Paragraph({
              children: [
                new TextRun({
                  text:
                    'Select Yes/No/NA as applicable and decide on the apparent prima facie risk of the engagement to decide whether to accept/continue the engagement or not.',
                  bold: true,
                }),
              ],
            }),
            new Paragraph(''),
            riskTable,
            new Paragraph(''),
            new Paragraph(`Decision - ${decisionLabel}`),
            ...(remarksLabel
              ? [new Paragraph(`${remarksLabel} - ${remarksValue || ''}`)]
              : []),
            new Paragraph(''),
            new Paragraph(''),
            new Table({
              width: { size: 100, type: WidthType.PERCENTAGE },
              rows: [
                new TableRow({ children: [makeCell('Prepared by', true), makeCell('Reviewed by', true)] }),
                new TableRow({ children: [makeCell(`Name: ${formState.preparedBy || ''}`), makeCell(`Name: ${formState.reviewedBy || ''}`)] }),
                new TableRow({ height: { value: 900, rule: HeightRule.ATLEAST }, children: [makeCell('Signature:'), makeCell('Signature:')] }),
                new TableRow({ children: [makeCell('Date:'), makeCell('Date:')] }),
              ],
            }),
          ],
        },
      ],
    });

    const blob = await Packer.toBlob(doc);
    const url = window.URL.createObjectURL(blob);
    const link = document.createElement('a');
    const clientName = formState.clientName || currentEngagement?.client_name || 'Client';
    const financialYear = currentEngagement?.financial_year || 'FY';
    link.href = url;
    link.download = `Engagement_Acceptance_Checklist_${clientName.replace(/\\s+/g, '_')}_${financialYear}.docx`;
    link.click();
    window.URL.revokeObjectURL(url);
  };

  const handleExportPdf = () => {
    const doc = new jsPDF({ unit: 'pt', format: 'a4' });
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    const margin = 40;
    const pageWidth = doc.internal.pageSize.getWidth();
    const maxWidth = pageWidth - margin * 2;

    const writeWrappedText = (text: string, startY: number, fontSize = 10) => {
      doc.setFontSize(fontSize);
      const lines = doc.splitTextToSize(text, maxWidth);
      doc.text(lines, margin, startY);
      return startY + lines.length * (fontSize + 4);
    };

    const topRows = [
      ['Topic', 'Engagement Acceptance/ Continuation Decision Checklist'],
      ['Client Name', formState.clientName],
      ['Engagement Type', formState.engagementType],
      ['Eng Period', formState.engagementPeriod],
      ['Prepared By', formState.preparedBy],
      ['Reviewed By', formState.reviewedBy],
    ];

    autoTable(doc, {
      startY: 40,
      body: topRows,
      theme: 'grid',
      styles: { fontSize: 9 },
    });

    const tableEndY = (doc as any).lastAutoTable?.finalY || 40;
    doc.setFontSize(11);
    doc.text('Client/Engagement Acceptance Decision Checklist', margin, tableEndY + 24);
    let currentY = writeWrappedText(
      'Select Yes/No/NA as applicable and decide on the apparent prima facie risk of the engagement to decide whether to accept/continue the engagement or not.',
      tableEndY + 36
    );

    autoTable(doc, {
      startY: currentY + 8,
      head: [['Does the Firm/ engagement team have reasons to have concerns about', 'Response', 'Remarks']],
      body: formState.items.map((item, idx) => [
        `${idx + 1}. ${item.criteria}`,
        item.response || '',
        item.remarks || '',
      ]),
      theme: 'grid',
      styles: { fontSize: 9 },
      headStyles: { fillColor: [230, 230, 230] },
    });

    currentY = (doc as any).lastAutoTable?.finalY || currentY + 32;
    const decisionLabel = getDecisionLabel(formState.decision);
    const remarksLabel =
      formState.decision === 'accept'
        ? 'Remarks for accepting'
        : formState.decision === 'reject'
          ? 'Remarks for not accepting'
          : '';
    const remarksValue =
      formState.decision === 'accept'
        ? formState.acceptRemarks
        : formState.decision === 'reject'
          ? formState.rejectRemarks
          : '';

    currentY = writeWrappedText(`Decision - ${decisionLabel}`, currentY + 18);
    if (remarksLabel) {
      currentY = writeWrappedText(`${remarksLabel} - ${remarksValue || ''}`, currentY);
    }

    autoTable(doc, {
      startY: currentY + 24,
      head: [['Prepared by', 'Reviewed by']],
      body: [
        [`Name: ${formState.preparedBy || ''}`, `Name: ${formState.reviewedBy || ''}`],
        ['Signature:\n\n', 'Signature:\n\n'],
      ],
      theme: 'grid',
      styles: { fontSize: 9 },
      headStyles: { fillColor: [230, 230, 230], textColor: 20 },
    });

    const clientName = formState.clientName || currentEngagement?.client_name || 'Client';
    const financialYear = currentEngagement?.financial_year || 'FY';
    doc.save(`Engagement_Acceptance_Checklist_${clientName.replace(/\\s+/g, '_')}_${financialYear}.pdf`);
  };

  const PreviewTable = () => (
    <div className="space-y-4 text-sm">
      <table className="w-full border-collapse table-fixed">
        <tbody>
          <tr>
            <td className="border px-2 py-1 font-semibold">Topic</td>
            <td className="border px-2 py-1 font-semibold">
              Engagement Acceptance/ Continuation Decision Checklist
            </td>
          </tr>
          <tr>
            <td className="border px-2 py-1 font-semibold">Client Name</td>
            <td className="border px-2 py-1">{formState.clientName}</td>
          </tr>
          <tr>
            <td className="border px-2 py-1 font-semibold">Engagement Type</td>
            <td className="border px-2 py-1">{formState.engagementType}</td>
          </tr>
          <tr>
            <td className="border px-2 py-1 font-semibold">Eng Period</td>
            <td className="border px-2 py-1">{formState.engagementPeriod}</td>
          </tr>
          <tr>
            <td className="border px-2 py-1 font-semibold">Prepared By</td>
            <td className="border px-2 py-1">{formState.preparedBy}</td>
          </tr>
          <tr>
            <td className="border px-2 py-1 font-semibold">Reviewed By</td>
            <td className="border px-2 py-1">{formState.reviewedBy}</td>
          </tr>
        </tbody>
      </table>

      <p className="font-semibold">Client/Engagement Acceptance Decision Checklist</p>

      <p className="font-semibold">
        Select Yes/No/NA as applicable and decide on the apparent prima facie risk of the engagement to decide whether to accept/continue the engagement or not.
      </p>

      <table className="w-full border-collapse table-auto">
        <thead>
          <tr className="bg-muted/40">
            <th className="border px-2 py-1 text-left align-top whitespace-normal break-words">
              Does the Firm/ engagement team have reasons to have concerns about
            </th>
            <th className="border px-2 py-1 text-left w-24">Response</th>
            <th className="border px-2 py-1 text-left w-56">Remarks</th>
          </tr>
        </thead>
        <tbody>
          {formState.items.map((item, idx) => (
            <tr key={item.id} className={idx % 2 === 1 ? 'bg-muted/20' : ''}>
              <td className="border px-2 py-1 align-top whitespace-normal break-words">
                {`${idx + 1}. ${item.criteria}`}
              </td>
              <td className="border px-2 py-1">{item.response}</td>
              <td className="border px-2 py-1">{item.remarks}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <p>Decision - {getDecisionLabel(formState.decision)}</p>
      {formState.decision === 'accept' && (
        <p>Remarks for accepting - {formState.acceptRemarks}</p>
      )}
      {formState.decision === 'reject' && (
        <p>Remarks for not accepting - {formState.rejectRemarks}</p>
      )}

      <table className="w-full table-fixed border-collapse">
        <thead>
          <tr className="bg-muted/40">
            <th className="border px-2 py-1 text-left">Prepared by</th>
            <th className="border px-2 py-1 text-left">Reviewed by</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td className="border px-2 py-1">Name: {formState.preparedBy}</td>
            <td className="border px-2 py-1">Name: {formState.reviewedBy}</td>
          </tr>
          <tr>
            <td className="h-16 border px-2 py-1 align-top">Signature:</td>
            <td className="h-16 border px-2 py-1 align-top">Signature:</td>
          </tr>
          <tr>
            <td className="border px-2 py-1">Date:</td>
            <td className="border px-2 py-1">Date:</td>
          </tr>
        </tbody>
      </table>
    </div>
  );

  return (
    <div className="grid min-h-0 flex-1 gap-4 overflow-y-auto scrollbar-thin lg:grid-cols-[minmax(0,1fr)_300px] lg:grid-rows-[minmax(0,1fr)] lg:overflow-hidden xl:grid-cols-[minmax(0,1fr)_340px]">
      <HeaderActions>
            <input
              ref={signedChecklistInputRef}
              type="file"
              accept=".pdf,.jpg,.jpeg,.png"
              multiple
              onChange={handleSignedChecklistUpload}
              className="hidden"
            />
        <Button variant="outline" size="sm" onClick={() => signedChecklistInputRef.current?.click()}>
          <UploadCloud className="h-4 w-4 mr-2" />
          Upload signed declaration
        </Button>
            <Dialog open={showPreview} onOpenChange={setShowPreview}>
              <DialogTrigger asChild>
                <Button variant="outline" size="sm">
                  <Eye className="h-4 w-4 mr-2" />
                  Preview
                </Button>
              </DialogTrigger>
              <DialogContent className="max-w-4xl">
                <DialogHeader>
                  <DialogTitle>Checklist Preview</DialogTitle>
                </DialogHeader>
                <div className="max-h-[65vh] overflow-y-auto pr-2">
                  <PreviewTable />
                </div>
              </DialogContent>
            </Dialog>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button size="sm">
              <FileDown className="h-4 w-4" />
              Export
              <ChevronDown className="h-4 w-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={() => { handleExportWord(); }}>
              <FileDown className="h-4 w-4 mr-2" />
              Export Word
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => { handleExportPdf(); }}>
              <FileDown className="h-4 w-4 mr-2" />
              Export PDF
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </HeaderActions>

      <Panel className="min-h-[420px] overflow-hidden lg:min-h-0">
        <PanelHeader
          icon={ClipboardCheck}
          tone="success"
          title="Engagement Acceptance Decision / Continuation Decision Checklist"
          subtitle="Select Yes/No/NA as applicable and decide on the apparent prima facie risk of the engagement to decide whether to accept/continue the engagement or not."
        />
        <div className="min-h-0 flex-1 overflow-auto scrollbar-thin">
            <table className="vera-table w-full border-collapse">
              <thead className="sticky top-0 z-10 bg-muted">
                <tr className="text-left uppercase tracking-wide text-muted-foreground">
                  <th className="w-10">#</th>
                  <th>Does the Firm/ engagement team have reasons to have concerns about</th>
                  <th className="w-28">Response</th>
                  <th className="w-40 xl:w-56">Remarks</th>
                  <th className="w-24"><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {formState.items.map((item, idx) => (
                  <tr key={item.id} className={idx % 2 === 1 ? 'bg-muted/40' : undefined}>
                    <td className="w-10 text-muted-foreground">{idx + 1}</td>
                    <td className="break-words">
                      {editingId === item.id && item.isCustom && isEditing ? (
                        <Input
                          value={editingValue}
                          onChange={(e) => setEditingValue(e.target.value)}
                        />
                      ) : (
                        item.criteria
                      )}
                    </td>
                    <td>
                      <Select
                        value={item.response || ''}
                        onValueChange={(value) => updateResponse(idx, value)}
                        disabled={!isEditing}
                      >
                        <SelectTrigger>
                          <SelectValue placeholder="Select" />
                        </SelectTrigger>
                        <SelectContent>
                          {RESPONSE_OPTIONS.map((opt) => (
                            <SelectItem key={opt} value={opt}>
                              {opt}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </td>
                    <td>
                      <Input
                        value={item.remarks}
                        onChange={(e) => updateRemarks(idx, e.target.value)}
                        placeholder="Remarks"
                        disabled={!isEditing}
                      />
                    </td>
                    <td>
                      <div className="flex items-center justify-end">
                        {!item.isCustom ? (
                          <>
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-8 w-8 opacity-50"
                              disabled
                              title="Fixed item"
                            >
                              <Pencil className="h-4 w-4" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-8 w-8 opacity-50"
                              disabled
                              title="Fixed item"
                            >
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          </>
                        ) : !isEditing ? (
                          <>
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-8 w-8 opacity-50"
                              disabled
                              title="Editing disabled"
                            >
                              <Pencil className="h-4 w-4" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-8 w-8 opacity-50"
                              disabled
                              title="Editing disabled"
                            >
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          </>
                        ) : editingId === item.id ? (
                          <>
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-8 w-8"
                              onClick={() => saveEditCriteria(idx)}
                              title="Save"
                            >
                              <Check className="h-4 w-4" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-8 w-8"
                              onClick={cancelEditCriteria}
                              title="Cancel"
                            >
                              <X className="h-4 w-4" />
                            </Button>
                          </>
                        ) : (
                          <>
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-8 w-8"
                              onClick={() => startEditCriteria(item)}
                              title="Edit"
                            >
                              <Pencil className="h-4 w-4" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-8 w-8 text-destructive hover:text-destructive"
                              onClick={() => deleteCriteria(item.id)}
                              title="Delete"
                            >
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
        </div>
        <PanelFooter>
            <Input
              value={newCriteria}
              onChange={(e) => setNewCriteria(e.target.value)}
              placeholder="Add new checklist item"
              className="min-w-[200px] flex-1"
              disabled={!isEditing}
            />
            <Button variant="outline" size="sm" onClick={handleAddCriteria} disabled={!isEditing}>
              <Plus className="h-4 w-4" />
              Add line item
            </Button>
        </PanelFooter>
      </Panel>

      <div className="flex min-w-0 flex-col gap-4 lg:min-h-0 lg:overflow-y-auto lg:scrollbar-thin">
        <Panel className="shrink-0">
          <PanelHeader icon={Building2} title="Engagement" className="py-2.5" />
          <div className="px-5 py-3">
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label>Client Name</Label>
            <Input
              value={formState.clientName}
              onChange={(e) => setFormState((prev) => ({ ...prev, clientName: e.target.value }))}
              disabled={!isEditing}
            />
          </div>
          <div className="space-y-1.5">
            <Label>Engagement Type</Label>
            <Input
              value={formState.engagementType}
              onChange={(e) => setFormState((prev) => ({ ...prev, engagementType: e.target.value }))}
              disabled={!isEditing}
            />
          </div>
          <div className="space-y-1.5">
            <Label>Engagement Period</Label>
            <Input
              value={formState.engagementPeriod}
              onChange={(e) => setFormState((prev) => ({ ...prev, engagementPeriod: e.target.value }))}
              disabled={!isEditing}
            />
          </div>
        </div>

          </div>
        </Panel>

        <Panel className="shrink-0">
          <PanelHeader icon={Shield} tone="primary" title="Decision" className="py-2.5" />
          <div className="space-y-3 px-5 py-3">
            <RadioGroup
              value={formState.decision}
              onValueChange={(value) =>
                setFormState((prev) => ({ ...prev, decision: value as DecisionOutcome }))
              }
              className="flex flex-wrap gap-4"
            >
              <div className="flex items-center gap-2">
                <RadioGroupItem id="decision-accept" value="accept" disabled={!isEditing} />
                <Label htmlFor="decision-accept" className="font-normal">
                  Accept
                </Label>
              </div>
              <div className="flex items-center gap-2">
                <RadioGroupItem id="decision-reject" value="reject" disabled={!isEditing} />
                <Label htmlFor="decision-reject" className="font-normal">
                  Reject
                </Label>
              </div>
            </RadioGroup>
          {formState.decision === 'accept' && (
            <div className="space-y-1.5">
              <Label>Remarks for accepting</Label>
              <Textarea
                rows={3}
                value={formState.acceptRemarks}
                onChange={(e) => setFormState((prev) => ({ ...prev, acceptRemarks: e.target.value }))}
                placeholder="Mention brief reasons for accepting the engagement."
                disabled={!isEditing}
              />
            </div>
          )}
          {formState.decision === 'reject' && (
            <div className="space-y-1.5">
              <Label>Remarks for not accepting</Label>
              <Textarea
                rows={3}
                value={formState.rejectRemarks}
                onChange={(e) => setFormState((prev) => ({ ...prev, rejectRemarks: e.target.value }))}
                placeholder="If not accepting, please mention a brief reason of not accepting the assignment."
                disabled={!isEditing}
              />
            </div>
          )}
            <div className="space-y-1.5">
              <Label>Prepared by</Label>
              <Select
                value={formState.preparedBy}
                onValueChange={(value) => setFormState((prev) => ({ ...prev, preparedBy: value }))}
                disabled={!isEditing}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Select team member" />
                </SelectTrigger>
                <SelectContent>
                  {teamMembers.length === 0 && (
                    <SelectItem value="__none" disabled>
                      No team members assigned
                    </SelectItem>
                  )}
                  {teamMembers.map((member) => (
                    <SelectItem key={member.user_id} value={member.full_name}>
                      {member.full_name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Reviewed by</Label>
              <Select
                value={formState.reviewedBy}
                onValueChange={(value) => setFormState((prev) => ({ ...prev, reviewedBy: value }))}
                disabled={!isEditing}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Select team member" />
                </SelectTrigger>
                <SelectContent>
                  {teamMembers.length === 0 && (
                    <SelectItem value="__none" disabled>
                      No team members assigned
                    </SelectItem>
                  )}
                  {teamMembers.map((member) => (
                    <SelectItem key={member.user_id} value={member.full_name}>
                      {member.full_name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <PanelFooter className="justify-end">
            {isEditing ? (
              <>
                <Button size="sm" variant="outline" onClick={handleResetChecklist}>
                  Reset
                </Button>
                <Button size="sm" onClick={handleSaveChecklist}>
                  <Save className="h-4 w-4" />
                  Save
                </Button>
              </>
            ) : (
              <Button size="sm" variant="outline" onClick={handleEditChecklist}>
                Edit
              </Button>
            )}
          </PanelFooter>
        </Panel>

        <Panel className="shrink-0">
          <PanelHeader icon={UploadCloud} tone="warning" title="Signed declaration uploads" className="py-2.5" />
          <div className="px-5 py-3">{renderFileList(signedChecklistFiles)}</div>
        </Panel>
      </div>
    </div>
  );
}
