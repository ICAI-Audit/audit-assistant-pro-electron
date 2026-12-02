import { Button } from '@/components/ui/button';
import { Panel, PanelBody, EmptyUploads } from '@/components/vera/layout';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Separator } from '@/components/ui/separator';
import { useEngagement } from '@/contexts/EngagementContext';
import { useAuth } from '@/contexts/AuthContext';
import { useEngagementRecord, useRecordAutosave } from '@/hooks/useEngagementRecord';
import { EvidenceFile, useEvidenceFiles } from '@/hooks/useEvidenceFiles';
import { useFirmSettings } from '@/hooks/useFirmSettings';
import { Eye, FileDown, ShieldCheck, UploadCloud } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import jsPDF from 'jspdf';
import { AlignmentType, Document, Packer, Paragraph, TextRun } from 'docx';
import { formatDisplayDate } from '@/utils/displayDate.js';

type DeclarationType = 'audit' | 'assurance';

type IndependenceFormState = {
  declarationType: DeclarationType;
  firmName: string;
  declarantName: string;
  membershipNo: string;
  designation: string;
  clientName: string;
  financialYear: string;
  engagementPeriod: string;
  declarationDate: string;
  place: string;
};

const AUDIT_POINTS = [
  'I do not hold any security or interest in the audit client, its holding, subsidiary or associate companies.',
  'My immediate family members do not hold any security or interest in the audit client or its related entities.',
  'My relatives (other than immediate family) do not hold any security or interest exceeding the prescribed limits.',
  'Neither I nor my immediate family members have any prohibited loans or guarantees with the audit client or its related entities.',
  'I or my relatives have not provided any guarantee or security in excess of prescribed limits.',
  'None of my relatives are directors, key managerial personnel or employees of the audit client in a position of significant influence.',
  'Neither I nor my immediate family members act as trustee or executor of any trust having prohibited financial interest in the audit client.',
  'I or my immediate family members are not beneficiaries of any trust or estate having financial interest in the audit client.',
  'I do not maintain any bank deposit, brokerage or insurance relationship with the audit client other than on normal commercial terms.',
  'I do not have any close personal relationship with directors or senior management of the audit client.',
  'I have not accepted and shall not accept any gifts or favours other than of a token nature.',
  'I was not employed by the audit client or its related entities during the audit engagement period.',
  'I undertake to immediately inform the firm if any independence issue arises during the engagement.',
];

const ASSURANCE_POINTS = [
  'I or my immediate family members do not have any direct or material indirect financial interest in the assurance client.',
  'I or my immediate family members have not acted as trustee or executor of any trust having prohibited financial interest.',
  'I or my immediate family members are not beneficiaries of any trust or estate having financial interest in the client.',
  'I or my immediate family members do not have any loans with the client other than those permitted under normal commercial terms.',
  'I or my immediate family members do not maintain bank accounts, brokerage accounts or similar relationships except in the ordinary course of business.',
  'I do not have any close personal relationship with directors or officers of the client that may impair independence.',
  'None of my immediate family members are directors, officers or employees in positions of significant influence.',
  'No close family member holds a position of significant influence in the client.',
  'I was not employed by the client during the engagement period or one year prior thereto.',
  'I have not accepted and shall not accept any gifts or favours other than of a token nature.',
  'I undertake to immediately inform the firm if any independence issue arises during the engagement.',
];

const buildEngagementPeriod = (financialYear?: string) => {
  if (!financialYear) return 'For the year ended March 31, XXXX';
  const match = financialYear.match(/(\d{4})\D+(\d{2,4})/);
  if (!match) return `For the year ended March 31, ${financialYear}`;
  const startYear = Number(match[1]);
  const endPart = match[2];
  let endYear = Number(endPart);
  if (endPart.length === 2) {
    endYear = Math.floor(startYear / 100) * 100 + endYear;
  }
  if (!Number.isFinite(endYear) || endYear < 1900) {
    return `For the year ended March 31, ${financialYear}`;
  }
  return `For the year ended March 31, ${endYear}`;
};

export function IndependenceDeclaration() {
  const { currentEngagement } = useEngagement();
  const { firmSettings } = useFirmSettings();
  const { files, uploadFile, downloadFile, getFileUrl } = useEvidenceFiles(currentEngagement?.id);
  const signedInputRef = useRef<HTMLInputElement>(null);
  const [showPreview, setShowPreview] = useState(false);

  const defaultState = useMemo<IndependenceFormState>(() => ({
    declarationType: 'audit',
    firmName: firmSettings?.firm_name || '',
    declarantName: '',
    membershipNo: '',
    designation: '',
    clientName: currentEngagement?.client_name || '',
    financialYear: currentEngagement?.financial_year || '',
    engagementPeriod: buildEngagementPeriod(currentEngagement?.financial_year),
    declarationDate: '',
    place: '',
  }), [currentEngagement?.client_name, currentEngagement?.financial_year, currentEngagement?.id, firmSettings?.firm_name]);

  const [formState, setFormState] = useState<IndependenceFormState>(defaultState);

  const storageKey = currentEngagement?.id
    ? `independence_declaration_${currentEngagement.id}`
    : null;

  // DB-29: a declaration is made by one person, so it is kept per engagement and per user in engagement_records.
  // The old device-wide localStorage value is moved to the first user who opens it on this device.
  const { user, profile } = useAuth();
  const declarantUserId = profile?.user_id || user?.id || null;
  const record = useEngagementRecord<Partial<IndependenceFormState>>(
    declarantUserId ? currentEngagement?.id : null,
    'independence_declaration',
    { recordKey: declarantUserId || '', userId: declarantUserId, legacyStorageKey: storageKey },
  );
  const recordAddress = storageKey && declarantUserId ? `${storageKey}:${declarantUserId}` : null;
  const [hydratedFor, setHydratedFor] = useState<string | null>(null);
  const hydratedForRef = useRef<string | null>(null);

  // Fill the form once per engagement and user, when the record has loaded; later saves do not refill it.
  useEffect(() => {
    if (!recordAddress || !record.loaded) {
      hydratedForRef.current = null;
      setHydratedFor(null);
      return;
    }
    if (hydratedForRef.current === recordAddress) return;
    hydratedForRef.current = recordAddress;
    setFormState(record.value ? { ...defaultState, ...record.value } : defaultState);
    setHydratedFor(recordAddress);
  }, [defaultState, recordAddress, record.loaded, record.value]);

  useRecordAutosave(record.save, formState, hydratedFor !== null && hydratedFor === recordAddress);

  useEffect(() => {
    if (!firmSettings?.firm_name) return;
    setFormState((prev) => {
      if (prev.firmName?.trim()) return prev;
      return { ...prev, firmName: firmSettings.firm_name || '' };
    });
  }, [firmSettings?.firm_name]);

  const signedFiles = files.filter(
    (file) => file.file_type === 'independence_confirmation'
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
      return <EmptyUploads />;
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
              <Button size="sm" onClick={() => openFilePreview(item)}>
                <Eye className="h-4 w-4 mr-2" />
                Preview
              </Button>
              <Button size="sm" onClick={() => downloadFile(item)}>
                <FileDown className="h-4 w-4 mr-2" />
                Download
              </Button>
            </div>
          </div>
        ))}
      </div>
    );
  };

  const handleSignedUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const selected = Array.from(event.target.files || []);
    if (selected.length === 0) return;

    const validExtensions = ['pdf', 'jpg', 'jpeg', 'png'];
    const invalidFiles = selected.filter((item) => {
      const fileExtension = item.name.split('.').pop()?.toLowerCase();
      return !fileExtension || !validExtensions.includes(fileExtension);
    });
    if (invalidFiles.length) {
      toast.error('Invalid file format. Only PDF, JPG, JPEG, or PNG files are allowed.');
      event.target.value = '';
    }

    if (!currentEngagement) {
      toast.error('Please select an engagement before uploading.');
      event.target.value = '';
      return;
    }

    for (const file of selected) {
      const fileExtension = file.name.split('.').pop()?.toLowerCase();
      if (!fileExtension || !validExtensions.includes(fileExtension)) {
        continue;
      }

      await uploadFile(file, {
        name: file.name,
        file_type: 'independence_confirmation',
      });
    }

    event.target.value = '';
  };

  const getPoints = () => (
    formState.declarationType === 'audit' ? AUDIT_POINTS : ASSURANCE_POINTS
  );

  const buildIntroText = () => {
    const firmName = formState.firmName || '_____________________';
    const declarantName = formState.declarantName || '_____________________';
    const membershipNo = formState.membershipNo || '_____________________';
    const designation = formState.designation || '_____________________';
    const clientName = formState.clientName || '_____________________';

    if (formState.declarationType === 'audit') {
      const financialYear = formState.financialYear || '_____________________';
      return `I, ${declarantName}, holding Membership No. ${membershipNo}, designated as ${designation} in ${firmName}, confirm that I am part of the audit engagement team for the audit of ${clientName} for the financial year ${financialYear}.`;
    }

    const engagementPeriod = formState.engagementPeriod || '_____________________';
    return `I, ${declarantName}, holding Membership No. ${membershipNo}, designated as ${designation} in ${firmName}, confirm that I am part of the assurance engagement team for ${clientName} for the period ${engagementPeriod}.`;
  };

  const getComplianceText = () => (
    formState.declarationType === 'audit'
      ? 'I hereby confirm compliance with the applicable independence requirements under the Code of Ethics issued by ICAI and the Companies Act, 2013.'
      : 'I hereby confirm compliance with the applicable independence requirements under the Code of Ethics issued by ICAI.'
  );

  const handleExportWord = async () => {
    const title =
      formState.declarationType === 'audit'
        ? 'Engagement-wise Independence Declaration - Audit Engagement'
        : 'Engagement-wise Independence Declaration - Assurance Engagement';

    const doc = new Document({
      sections: [
        {
          children: [
            new Paragraph({
              alignment: AlignmentType.CENTER,
              children: [new TextRun({ text: title, bold: true })],
            }),
            new Paragraph(''),
            new Paragraph({ children: [new TextRun({ text: 'To', bold: true })] }),
            new Paragraph(formState.firmName || '_____________________'),
            new Paragraph(''),
            new Paragraph(buildIntroText()),
            new Paragraph(''),
            new Paragraph(getComplianceText()),
            new Paragraph(''),
            ...getPoints().map(
              (point, index) => new Paragraph({ text: `${index + 1}. ${point}` })
            ),
            new Paragraph(''),
            new Paragraph({ children: [new TextRun({ text: 'Declaration', bold: true })] }),
            new Paragraph(''),
            new Paragraph(
              'I confirm that the above declaration is true and correct to the best of my knowledge and belief.'
            ),
            new Paragraph(''),
            new Paragraph(`Name: ${formState.declarantName || '____________________'}`),
            new Paragraph(`Membership No.: ${formState.membershipNo || '____________________'}`),
            new Paragraph(`Designation: ${formState.designation || '____________________'}`),
            new Paragraph(''),
            new Paragraph(`Signature: ${formState.declarantName || '____________________'}`),
            new Paragraph(`Date: ${formState.declarationDate || '____________________'}`),
            new Paragraph(`Place: ${formState.place || '____________________'}`),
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
    link.download = `Independence_Declaration_${clientName.replace(/\s+/g, '_')}_${financialYear}.docx`;
    link.click();
    window.URL.revokeObjectURL(url);
  };

  const handleExportPdf = () => {
    const doc = new jsPDF({ unit: 'pt', format: 'a4' });
    const margin = 40;
    const pageWidth = doc.internal.pageSize.getWidth();
    const maxWidth = pageWidth - margin * 2;

    const title =
      formState.declarationType === 'audit'
        ? 'Engagement-wise Independence Declaration - Audit Engagement'
        : 'Engagement-wise Independence Declaration - Assurance Engagement';

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.text(title, pageWidth / 2, 40, { align: 'center' });

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);

    const writeWrappedText = (text: string, startY: number) => {
      const lines = doc.splitTextToSize(text, maxWidth);
      doc.text(lines, margin, startY);
      return startY + lines.length * 14;
    };

    let currentY = 64;
    currentY = writeWrappedText('To', currentY);
    currentY = writeWrappedText(formState.firmName || '_____________________', currentY);
    currentY += 6;
    currentY = writeWrappedText(buildIntroText(), currentY);
    currentY += 6;
    currentY = writeWrappedText(getComplianceText(), currentY);
    currentY += 6;

    getPoints().forEach((point, index) => {
      currentY = writeWrappedText(`${index + 1}. ${point}`, currentY + 2);
    });

    currentY += 6;
    currentY = writeWrappedText('Declaration', currentY);
    currentY += 2;
    currentY = writeWrappedText(
      'I confirm that the above declaration is true and correct to the best of my knowledge and belief.',
      currentY
    );
    currentY += 6;
    currentY = writeWrappedText(`Name: ${formState.declarantName || '____________________'}`, currentY);
    currentY = writeWrappedText(`Membership No.: ${formState.membershipNo || '____________________'}`, currentY);
    currentY = writeWrappedText(`Designation: ${formState.designation || '____________________'}`, currentY);
    currentY += 6;
    currentY = writeWrappedText(`Signature: ${formState.declarantName || '____________________'}`, currentY);
    currentY = writeWrappedText(`Date: ${formState.declarationDate || '____________________'}`, currentY);
    writeWrappedText(`Place: ${formState.place || '____________________'}`, currentY);

    const clientName = formState.clientName || currentEngagement?.client_name || 'Client';
    const financialYear = currentEngagement?.financial_year || 'FY';
    doc.save(`Independence_Declaration_${clientName.replace(/\s+/g, '_')}_${financialYear}.pdf`);
  };

  const PreviewContent = () => (
    <div className="space-y-4 text-sm">
      <p className="text-center font-semibold">
        {formState.declarationType === 'audit'
          ? 'Engagement-wise Independence Declaration - Audit Engagement'
          : 'Engagement-wise Independence Declaration - Assurance Engagement'}
      </p>
      <div>
        <p className="font-semibold">To</p>
        <p>{formState.firmName || '____________________'}</p>
      </div>
      <p>{buildIntroText()}</p>
      <p>{getComplianceText()}</p>
      <ol className="list-decimal list-inside space-y-1">
        {getPoints().map((point) => (
          <li key={point}>{point}</li>
        ))}
      </ol>
      <p className="font-semibold">Declaration</p>
      <p>I confirm that the above declaration is true and correct to the best of my knowledge and belief.</p>
      <div className="space-y-1">
        <p>Name: {formState.declarantName || '____________________'}</p>
        <p>Membership No.: {formState.membershipNo || '____________________'}</p>
        <p>Designation: {formState.designation || '____________________'}</p>
        <p>Signature: {formState.declarantName || '____________________'}</p>
        <p>Date: {formState.declarationDate || '____________________'}</p>
        <p>Place: {formState.place || '____________________'}</p>
      </div>
    </div>
  );

  return (
    <Panel className="min-h-[360px] md:min-h-0">
      <header className="shrink-0 border-b px-5 py-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-2">
            <h2 className="flex items-center gap-2 text-base font-semibold">
              <ShieldCheck className="h-5 w-5" />
              Independence Declaration
            </h2>
            <p className="text-[13px] text-muted-foreground">Generate engagement-wise independence declarations for team members.</p>
          </div>
          <div className="flex flex-wrap gap-2">
              <input
                ref={signedInputRef}
                type="file"
                accept=".pdf,.jpg,.jpeg,.png"
                multiple
                onChange={handleSignedUpload}
                className="hidden"
              />
            <Button size="sm" onClick={() => signedInputRef.current?.click()}>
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
                  <DialogTitle>Independence Declaration Preview</DialogTitle>
                </DialogHeader>
                <div className="max-h-[65vh] overflow-y-auto pr-2">
                  <PreviewContent />
                </div>
              </DialogContent>
            </Dialog>
            <Button variant="outline" size="sm" onClick={handleExportWord}>
              <FileDown className="h-4 w-4 mr-2" />
              Export Word
            </Button>
            <Button variant="outline" size="sm" onClick={handleExportPdf}>
              <FileDown className="h-4 w-4 mr-2" />
              Export PDF
            </Button>
          </div>
        </div>
      </header>
      <PanelBody className="space-y-4">
        <div>
          <Label className="text-sm font-semibold">Signed independence declaration uploads</Label>
          <p className="text-xs text-muted-foreground mt-1">
            Supported formats: PDF (.pdf), JPG/JPEG (.jpg, .jpeg), PNG (.png)
          </p>
          <div className="mt-2">
            {renderFileList(signedFiles)}
          </div>
        </div>

        <Separator />

        <div className="grid gap-4 md:grid-cols-2">
          <div className="space-y-2 md:col-span-2">
            <Label>Declaration Type</Label>
            <Select
              value={formState.declarationType}
              onValueChange={(value) =>
                setFormState((prev) => ({ ...prev, declarationType: value as DeclarationType }))
              }
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="audit">Audit Engagement</SelectItem>
                <SelectItem value="assurance">Assurance Engagement</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label>Firm Name</Label>
            <Input
              value={formState.firmName}
              onChange={(e) => setFormState((prev) => ({ ...prev, firmName: e.target.value }))}
            />
          </div>
          <div className="space-y-2">
            <Label>Client Name</Label>
            <Input
              value={formState.clientName}
              onChange={(e) => setFormState((prev) => ({ ...prev, clientName: e.target.value }))}
            />
          </div>
        </div>

        <Separator />

        <div className="grid gap-4 md:grid-cols-2">
          <div className="space-y-2">
            <Label>Declarant Name</Label>
            <Input
              value={formState.declarantName}
              onChange={(e) => setFormState((prev) => ({ ...prev, declarantName: e.target.value }))}
            />
          </div>
          <div className="space-y-2">
            <Label>Membership No.</Label>
            <Input
              value={formState.membershipNo}
              onChange={(e) => setFormState((prev) => ({ ...prev, membershipNo: e.target.value }))}
            />
          </div>
          <div className="space-y-2">
            <Label>Designation</Label>
            <Input
              value={formState.designation}
              onChange={(e) => setFormState((prev) => ({ ...prev, designation: e.target.value }))}
            />
          </div>
          {formState.declarationType === 'audit' ? (
            <div className="space-y-2 md:col-span-2">
              <Label>Financial Year</Label>
              <Input
                value={formState.financialYear}
                onChange={(e) => setFormState((prev) => ({ ...prev, financialYear: e.target.value }))}
              />
            </div>
          ) : (
            <div className="space-y-2 md:col-span-2">
              <Label>Engagement Period</Label>
              <Input
                value={formState.engagementPeriod}
                onChange={(e) => setFormState((prev) => ({ ...prev, engagementPeriod: e.target.value }))}
              />
            </div>
          )}
          <div className="space-y-2">
            <Label>Date</Label>
            <Input
              type="date"
              value={formState.declarationDate}
              onChange={(e) => setFormState((prev) => ({ ...prev, declarationDate: e.target.value }))}
            />
          </div>
          <div className="space-y-2">
            <Label>Place</Label>
            <Input
              value={formState.place}
              onChange={(e) => setFormState((prev) => ({ ...prev, place: e.target.value }))}
            />
          </div>
        </div>
      </PanelBody>
    </Panel>
  );
}
