import { useState, useRef, useEffect } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogClose,
  DialogTrigger,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Upload,
  Search,
  FileText,
  Image,
  File,
  Download,
  Eye,
  FolderOpen,
  Loader2,
  AlertCircle,
  Lock,
  Pencil
} from 'lucide-react';
import { toast } from 'sonner';
import { EditEvidenceDetailsDialog } from '@/components/evidence/EditEvidenceDetailsDialog';
import { editDetailsBlock, VAULT_FILE_TYPES } from '@/lib/evidenceDetails';
import { formatDisplayDate } from '@/utils/displayDate.js';
import { cn } from '@/lib/utils';
import { useEvidenceFiles, EvidenceFile } from '@/hooks/useEvidenceFiles';
import { useEngagement } from '@/contexts/EngagementContext';
import { useAuth } from '@/contexts/AuthContext';
import { Skeleton } from '@/components/ui/skeleton';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { evidenceFileKind, evidenceSources, evidenceTypeLabel } from '@/lib/evidenceSource';
import {
  canDeleteVaultFile,
  checkUpload,
  evidenceFileSize,
  UPLOAD_ACCEPT,
  UPLOAD_LIMITS_TEXT,
  vaultUsedIn,
} from '@/lib/evidenceLinks';
import { ApprovalActions } from '@/components/audit/ApprovalActions';
import { UnlockDialog } from '@/components/audit/UnlockDialog';
import { UsedIn } from '@/components/evidence/UsedIn';
import { useEvidenceUsage } from '@/components/evidence/useEvidenceUsage';
import { useDeleteEvidenceFile } from '@/components/evidence/useDeleteEvidenceFile';
import { downloadEvidenceFile, openEvidenceFile } from '@/components/evidence/openEvidenceFile';

const getFileIcon = (mimeType: string | null) => {
  if (!mimeType) return File;
  if (mimeType.includes('image')) return Image;
  if (mimeType.includes('pdf')) return FileText;
  return File;
};

export default function EvidenceVault() {
  const { currentEngagement } = useEngagement();
  const { user, role } = useAuth();
  const location = useLocation();
  const searchFromLink = new URLSearchParams(location.search).get('search') ?? '';
  const [searchTerm, setSearchTerm] = useState(searchFromLink);
  useEffect(() => { setSearchTerm(searchFromLink); }, [location.key, searchFromLink]);
  const [isUploadDialogOpen, setIsUploadDialogOpen] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [evidenceType, setEvidenceType] = useState('document');
  const [workpaperRef, setWorkpaperRef] = useState('');
  const [uploading, setUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const {
    files,
    loading,
    error: filesError,
    uploadFile,
    updateFile,
    markPrepared,
    markReviewed,
    approveFile,
    unlockFile,
    canReview,
    canApprove,
    canUnlock,
    refetch: refetchFiles,
  } = useEvidenceFiles();
  const [unlockDialogFile, setUnlockDialogFile] = useState<EvidenceFile | null>(null);
  // T-143: the file whose details (name, type, reference) are being edited.
  const [editingFile, setEditingFile] = useState<EvidenceFile | null>(null);
  const managerOrAbove = role === 'admin' || role === 'partner' || role === 'manager';
  // T-141: where each file is used, from the evidence-links service; refreshed when links or files change.
  const usage = useEvidenceUsage(currentEngagement?.id);
  // Fix round 6: on a closed assignment (main's rule, said by the service) nothing is uploaded; the screen says why.
  const closedMessage = usage.status === 'ready' ? usage.closedMessage ?? null : null;
  const { requestDelete, dialog: deleteDialog } = useDeleteEvidenceFile();

  // Checked for the picker and for drag-and-drop alike; uploadFile checks again.
  const uploadProblem = selectedFile ? checkUpload(selectedFile) : null;

  const filteredEvidence = files.filter((ev) => {
    const matchesSearch =
      ev.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
      (ev.workpaper_ref?.toLowerCase().includes(searchTerm.toLowerCase()) ?? false);

    return matchesSearch;
  });

  const handleDrag = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.type === 'dragenter' || e.type === 'dragover') {
      setDragActive(true);
    } else if (e.type === 'dragleave') {
      setDragActive(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      setSelectedFile(e.dataTransfer.files[0]);
    }
  };

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      setSelectedFile(e.target.files[0]);
    }
    e.target.value = '';
  };

  const handleUpload = async () => {
    if (!selectedFile || !user || uploadProblem) return;

    setUploading(true);
    try {
      const uploadedFile = await uploadFile(selectedFile, {
        name: selectedFile.name,
        file_type: evidenceType,
        workpaper_ref: workpaperRef || undefined,
      });
      // A refused or failed upload keeps the dialog open; the hook has said why.
      if (!uploadedFile) return;

      // Reset form
      setSelectedFile(null);
      setEvidenceType('document');
      setWorkpaperRef('');
      setIsUploadDialogOpen(false);
    } finally {
      setUploading(false);
    }
  };

  const handleUnlock = async (reason: string) => {
    if (!unlockDialogFile) return;
    await unlockFile(unlockDialogFile.id, reason);
    setUnlockDialogFile(null);
  };

  if (!currentEngagement) {
    return (
      <div className="space-y-6 animate-fade-in">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Evidence Vault</h1>
          <p className="text-muted-foreground mt-1">
            Upload and manage the files of an assignment
          </p>
        </div>
        <Alert>
          <AlertCircle className="h-4 w-4" />
          <AlertDescription>
            Choose an assignment from the sidebar to see its files in the Evidence Vault.
          </AlertDescription>
        </Alert>
      </div>
    );
  }

  return (
    <div className="space-y-6 animate-fade-in">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Evidence Vault</h1>
          <p className="text-muted-foreground mt-1">
            {currentEngagement.client_name} - {currentEngagement.name}
          </p>
        </div>
        <Dialog
          open={isUploadDialogOpen}
          onOpenChange={(open) => {
            if (uploading) return;
            setIsUploadDialogOpen(open);
            if (!open) {
              // Closing wave (hand test D1): Cancel, Escape or a click outside empties the dialog, as an upload does.
              setDragActive(false);
              setSelectedFile(null);
              setEvidenceType('document');
              setWorkpaperRef('');
            }
          }}
        >
          <DialogTrigger asChild>
            <Button className="gap-2" disabled={Boolean(closedMessage)}>
              <Upload className="h-4 w-4" />
              Upload file
            </Button>
          </DialogTrigger>
          <DialogContent className="sm:max-w-lg">
            <DialogHeader>
              <DialogTitle>Upload a file</DialogTitle>
              <DialogDescription>
                Add a document, screenshot or other file to the Evidence Vault.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4 py-4">
              {/* Drop Zone */}
              <div
                className={cn(
                  'border-2 border-dashed rounded-lg p-8 text-center transition-colors cursor-pointer',
                  dragActive
                    ? 'border-primary bg-primary/5'
                    : 'border-border hover:border-primary/50',
                  selectedFile && !uploadProblem && 'border-primary bg-primary/5',
                  uploadProblem && 'border-destructive'
                )}
                onDragEnter={handleDrag}
                onDragLeave={handleDrag}
                onDragOver={handleDrag}
                onDrop={handleDrop}
                onClick={() => fileInputRef.current?.click()}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  className="hidden"
                  accept={UPLOAD_ACCEPT}
                  onChange={handleFileSelect}
                />
                {selectedFile ? (
                  <>
                    <FileText className="h-12 w-12 mx-auto text-primary mb-4" />
                    <p className="text-sm text-foreground font-medium mb-1">
                      {selectedFile.name}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {evidenceFileSize(selectedFile.size)} • Click to change
                    </p>
                  </>
                ) : (
                  <>
                    <FolderOpen className="h-12 w-12 mx-auto text-muted-foreground mb-4" />
                    <p className="text-sm text-foreground font-medium mb-1">
                      Drop a file here or click to choose one
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {UPLOAD_LIMITS_TEXT}
                    </p>
                  </>
                )}
              </div>
              {uploadProblem && (
                <p className="text-sm text-destructive" role="alert">{uploadProblem}</p>
              )}

              {/* Metadata */}
              <div className="space-y-4">
                <div className="space-y-2">
                  <Label>Type</Label>
                  <Select value={evidenceType} onValueChange={setEvidenceType}>
                    <SelectTrigger>
                      <SelectValue placeholder="Select type" />
                    </SelectTrigger>
                    <SelectContent>
                      {VAULT_FILE_TYPES.map((t) => (
                        <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label>Working paper reference</Label>
                  <Input
                    placeholder="e.g. A.1.1"
                    value={workpaperRef}
                    onChange={(e) => setWorkpaperRef(e.target.value)}
                  />
                </div>
              </div>
            </div>
            <div className="flex justify-end gap-3">
              <DialogClose asChild>
                <Button variant="outline" disabled={uploading}>
                  Cancel
                </Button>
              </DialogClose>
              <Button
                onClick={handleUpload}
                disabled={!selectedFile || Boolean(uploadProblem) || uploading}
              >
                {uploading ? (
                  <>
                    <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                    Uploading…
                  </>
                ) : (
                  'Upload'
                )}
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
        {[
          { label: 'Total files', value: files.length },
          { label: 'Documents', value: files.filter((e) => e.file_type === 'document').length },
          { label: 'Confirmations', value: files.filter((e) => e.file_type === 'confirmation').length },
          { label: 'Total size', value: evidenceFileSize(files.reduce((sum, e) => sum + (Number(e.file_size) || 0), 0)) },
        ].map((stat) => (
          <div key={stat.label} className="audit-card">
            <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">{stat.label}</p>
            {/* A div, not a p: the skeleton is a div. When the list failed to load, a dash, never a number that looks real. */}
            <div className="text-2xl font-bold text-foreground mt-1">
              {loading ? (
                <Skeleton className="h-8 w-12" />
              ) : filesError ? (
                <span className="text-muted-foreground" title="The files could not be loaded">—</span>
              ) : (
                stat.value
              )}
            </div>
          </div>
        ))}
      </div>

      {/* Search */}
      <div className="flex flex-col sm:flex-row gap-4">
        <div className="relative flex-1 max-w-md">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder="Search files"
            aria-label="Search files"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="pl-10"
          />
        </div>
      </div>

      {closedMessage && (
        <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status" data-testid="vault-closed">
          <Lock className="h-4 w-4 shrink-0" aria-hidden="true" />
          {closedMessage}
        </p>
      )}
      {filesError && (
        <Alert variant="destructive">
          <AlertCircle className="h-4 w-4" />
          <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
            <span>{filesError}</span>
            <Button variant="outline" size="sm" onClick={() => { void refetchFiles(); }}>Try again</Button>
          </AlertDescription>
        </Alert>
      )}
      {usage.status === 'failed' && (
        <Alert variant="destructive">
          <AlertCircle className="h-4 w-4" />
          <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
            <span>Where the files are used could not be checked.</span>
            <Button variant="outline" size="sm" onClick={() => { void usage.refresh(); }}>Try again</Button>
          </AlertDescription>
        </Alert>
      )}

      {/* Evidence Table */}
      <div className="audit-card p-0 overflow-hidden">
        <div className="overflow-x-auto">
          {/* T-141 third window re-check: fixed columns that fit at 1280 wide; long values are cut with "…" and shown
              whole in a tooltip, and no column is hidden. Closing round: Name and Used in share the free width; Size
              and the date are wide enough never to be cut; Type and the person are cut only as a last resort. */}
          <Table className="data-table table-fixed [&_td]:px-2 [&_th]:px-2">
            <TableHeader>
              <TableRow>
                <TableHead className="w-10"></TableHead>
                <TableHead>Name</TableHead>
                <TableHead className="w-32">Type</TableHead>
                <TableHead className="w-16">File type</TableHead>
                <TableHead className="w-[5.5rem]">Size</TableHead>
                <TableHead className="w-20" title="Working paper reference">WP ref</TableHead>
                <TableHead>Used in</TableHead>
                <TableHead className="w-32">Uploaded</TableHead>
                <TableHead className="w-[9.5rem]">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading ? (
                Array.from({ length: 3 }).map((_, i) => (
                  <TableRow key={i}>
                    <TableCell><Skeleton className="h-8 w-8" /></TableCell>
                    <TableCell><Skeleton className="h-4 w-48" /></TableCell>
                    <TableCell><Skeleton className="h-4 w-20" /></TableCell>
                    <TableCell><Skeleton className="h-4 w-24" /></TableCell>
                    <TableCell><Skeleton className="h-4 w-16" /></TableCell>
                    <TableCell><Skeleton className="h-4 w-12" /></TableCell>
                    <TableCell><Skeleton className="h-4 w-24" /></TableCell>
                    <TableCell><Skeleton className="h-4 w-20" /></TableCell>
                    <TableCell><Skeleton className="h-4 w-24" /></TableCell>
                  </TableRow>
                ))
              ) : filteredEvidence.length === 0 ? (
                filesError && files.length === 0 ? null : (
                  <TableRow>
                    <TableCell colSpan={9} className="h-24 text-center">
                      {files.length > 0 ? (
                        <p className="text-muted-foreground">No files match your search.</p>
                      ) : (
                        <div className="flex flex-col items-center gap-2 text-muted-foreground">
                          <FolderOpen className="h-8 w-8" />
                          <p>No files in the Evidence Vault for this assignment yet.</p>
                          {!closedMessage && (
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => setIsUploadDialogOpen(true)}
                            >
                              Upload file
                            </Button>
                          )}
                        </div>
                      )}
                    </TableCell>
                  </TableRow>
                )
              ) : (
                filteredEvidence.map((evidence) => {
                  const FileIcon = getFileIcon(evidence.mime_type);
                  const sources = evidenceSources(evidence.file_type);
                  const typeSource = sources.find((source) => source.href) || null;
                  const typeLabel = evidenceTypeLabel(evidence.file_type);
                  const usedIn = vaultUsedIn(usage, evidence);

                  return (
                    <TableRow key={evidence.id}>
                      <TableCell>
                        <div className="p-1.5 rounded bg-muted relative w-fit">
                          <FileIcon className="h-4 w-4 text-muted-foreground" />
                          {Boolean(Number(evidence.locked)) && (
                            <Lock className="h-3 w-3 text-warning absolute -top-1 -right-1" role="img" aria-label="Locked" />
                          )}
                        </div>
                      </TableCell>
                      <TableCell className="max-w-0">
                        <p className="truncate font-medium text-foreground" title={evidence.name}>{evidence.name}</p>
                      </TableCell>
                      <TableCell className="max-w-0">
                        {typeSource?.href ? (
                          <Link
                            to={typeSource.href}
                            title={`${typeLabel}: open ${typeSource.module}, where this file was uploaded`}
                            className="block max-w-full truncate rounded-md bg-muted px-2 py-1 text-xs text-primary underline-offset-2 hover:underline"
                          >
                            {typeLabel}
                          </Link>
                        ) : (
                          <span className="block max-w-full truncate rounded-md bg-muted px-2 py-1 text-xs" title={typeLabel}>{typeLabel}</span>
                        )}
                      </TableCell>
                      <TableCell className="max-w-0">
                        <span className="block max-w-full truncate rounded-md bg-muted px-2 py-1 text-xs font-medium" title={evidenceFileKind(evidence.name, evidence.mime_type)}>
                          {evidenceFileKind(evidence.name, evidence.mime_type)}
                        </span>
                      </TableCell>
                      <TableCell className="max-w-none overflow-visible whitespace-nowrap text-xs text-muted-foreground">
                        {evidenceFileSize(evidence.file_size)}
                      </TableCell>
                      <TableCell className="max-w-0 truncate font-mono text-xs" title={evidence.workpaper_ref || undefined}>
                        {evidence.workpaper_ref || '—'}
                      </TableCell>
                      <TableCell className="max-w-0">
                        {usedIn.kind === 'uses' ? (
                          <UsedIn
                            uses={usedIn.uses}
                            className="max-w-full"
                            fileId={evidence.id}
                            engagementId={currentEngagement.id}
                            removable={usage.status === 'ready' ? usage.removable?.[evidence.id] : undefined}
                            reasons={usage.status === 'ready' ? usage.reasons?.[evidence.id] : undefined}
                          />
                        ) : usedIn.kind === 'loading' ? (
                          <span className="text-xs text-muted-foreground">Loading…</span>
                        ) : usedIn.kind === 'failed' ? (
                          <span className="text-xs text-destructive" title={usedIn.message}>Could not be checked</span>
                        ) : (
                          <span className="text-xs text-muted-foreground">Not used</span>
                        )}
                      </TableCell>
                      <TableCell className="max-w-0">
                        <div className="min-w-0 text-xs text-muted-foreground">
                          <p className="whitespace-nowrap">{formatDisplayDate(evidence.created_at)}</p>
                          <p className="truncate" title={evidence.uploader_name || undefined}>{evidence.uploader_name}</p>
                        </div>
                      </TableCell>
                      <TableCell className="max-w-none overflow-visible">
                        <div className="flex items-center gap-1">
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8"
                            data-tip="View"
                            aria-label={`View ${evidence.name}`}
                            onClick={() => { void openEvidenceFile(evidence); }}
                          >
                            <Eye className="h-4 w-4" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8"
                            data-tip="Download"
                            aria-label={`Download ${evidence.name}`}
                            onClick={() => { void downloadEvidenceFile(evidence); }}
                          >
                            <Download className="h-4 w-4" />
                          </Button>
                          {(() => {
                            // T-143: shown to everyone; where not allowed it says why instead of opening.
                            // Fix round 1 (I-4): a file used in a locked place keeps its details; the pencil says where.
                            const blocked = editDetailsBlock(evidence, {
                              managerOrAbove,
                              closedMessage,
                              uses: usedIn.kind === 'uses' ? usedIn.uses : undefined,
                              reasons: usage.status === 'ready' ? usage.reasons?.[evidence.id] : undefined,
                            });
                            return (
                              <Button
                                variant="ghost"
                                size="icon"
                                className={cn('h-8 w-8', blocked && 'opacity-50')}
                                data-tip={blocked ?? 'Edit details'}
                                aria-label={blocked ? `Edit details of ${evidence.name}. ${blocked}` : `Edit details of ${evidence.name}`}
                                aria-disabled={blocked ? true : undefined}
                                data-testid="vault-edit-details"
                                onClick={() => {
                                  if (blocked) toast.info(blocked, { id: 'vault-edit-details' });
                                  else setEditingFile(evidence);
                                }}
                              >
                                <Pencil className="h-4 w-4" />
                              </Button>
                            );
                          })()}
                          <ApprovalActions
                            stage={evidence.approval_stage || 'draft'}
                            locked={evidence.locked}
                            canPrepare={!evidence.locked}
                            canReview={canReview}
                            canApprove={canApprove}
                            canUnlock={canUnlock}
                            canDelete={canDeleteVaultFile(role, evidence)}
                            onMarkPrepared={() => markPrepared(evidence.id)}
                            onMarkReviewed={() => markReviewed(evidence.id)}
                            onApprove={() => approveFile(evidence.id)}
                            onUnlock={() => setUnlockDialogFile(evidence)}
                            onDelete={() => { void requestDelete(evidence); }}
                          />
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        </div>
      </div>

      {/* Unlock Dialog */}
      <UnlockDialog
        open={!!unlockDialogFile}
        onOpenChange={(open) => !open && setUnlockDialogFile(null)}
        onConfirm={handleUnlock}
        itemName={unlockDialogFile?.name || 'file'}
      />
      {/* T-141: the delete question (lists the places the file is used in) */}
      {deleteDialog}
      {/* T-143: name, type and reference; the file itself does not change */}
      <EditEvidenceDetailsDialog file={editingFile} onClose={() => setEditingFile(null)} onSave={updateFile} />
    </div>
  );
}
