/** T-141: a place a Vault file can be linked at, e.g. { kind: 'ae-box', id } or { kind: 'tax-clause', id }. */
export interface EvidencePlace { kind: string; id: string }
/** One Vault file linked at a place. A link whose Vault row is gone has `missing: true` (and, in Audit Execution, fileId `missing:<attachment id>`). */
export interface EvidenceLink { fileId: string; name: string; fileType: string | null; mimeType: string | null; fileSize: number | null;
  filePath: string; missing: boolean; addedBy: string | null; addedAt: string | null; canRemove: boolean }
/** One place a Vault file is used: module is the screen's name, label says exactly where, route opens it. */
export interface EvidenceUse { kind: string; id: string; module: string; label: string; route: string; locked: boolean }
/** Every evidenceLinks call: { ok: true, ... } or { ok: false, reason, message } (message is plain words for the screen). */
export type EvidenceLinkResult<T> = ({ ok: true } & T)
  | { ok: false; reason: string; message: string; uses?: EvidenceUse[] };

declare global {
  interface Window {
    electronAPI: {
      platform: string;
      /** DB-12: admin-only permanent delete of an archived engagement, its cascaded rows and evidence files. */
      engagementPermanentDelete?: (engagementId: string) => Promise<{ ok: boolean; error?: string }>;
      /** T-139: Global Search; names of files and assignments the signed-in user may open. */
      globalSearch?: {
        search: (text: string) => Promise<import('./components/global-search/types').SearchResponse>;
      };
      /** T-141: Evidence Vault files linked at places of every module (main-process rules: electron/evidence-links.cjs). */
      evidenceLinks?: {
        list: (payload: { place: EvidencePlace }) => Promise<EvidenceLinkResult<{ links: EvidenceLink[] }>>;
        /** T-143: list's answers for an Audit Execution, its line items and its boxes, keyed "<kind>:<id>". */
        listExecution?: (payload: { programId: string }) => Promise<EvidenceLinkResult<{ lists: Record<string, unknown> }>>;
        usage: (payload: { engagementId: string }) => Promise<EvidenceLinkResult<{ uses: Record<string, EvidenceUse[]> }>>;
        usageOf: (payload: { fileId: string }) => Promise<EvidenceLinkResult<{ uses: EvidenceUse[] }>>;
        add: (payload: { place: EvidencePlace; fileIds: string[] }) => Promise<EvidenceLinkResult<{
          added: string[]; already: string[]; refused: { fileId: string; message: string }[];
        }>>;
        remove: (payload: { place: EvidencePlace; fileId: string }) => Promise<EvidenceLinkResult<{ removed: boolean }>>;
        /** May this user delete the file now? Changes nothing; `uses` is what the question shows (may be empty). */
        deleteCheck: (payload: { fileId: string }) => Promise<EvidenceLinkResult<{ uses: EvidenceUse[] }>>;
        /** Deletes only when the current uses are exactly `shownUses` ("<kind>:<id>" keys); otherwise reason 'in-use' with the current uses. */
        deleteFile: (payload: { fileId: string; shownUses: string[] }) => Promise<EvidenceLinkResult<{ deleted: true }>>;
        /** Opens the file in the system's default application (safe types only); reason 'not-openable' for any other type. */
        openFile: (payload: { fileId: string }) => Promise<EvidenceLinkResult<{ opened: true }>>;
      };
      clients?: {
        save: (payload: { clientId: string | null; master: Record<string, unknown> }) => Promise<{ success: true; data: { id: string } } | { success: false; error: string }>;
      };
      permanentFile: {
        request: (payload: import('./modules/permanent-file/types').PermanentFileRequest) => Promise<
          { success: true; data: import('./modules/permanent-file/types').PermanentFileData }
          | { success: false; error: string; code?: string }
        >;
      };
      app?: {
        exportFile: (payload: {
          defaultFilename: string;
          buffer: ArrayBuffer;
          mimeType?: string;
          showSaveDialog?: boolean;
          fileExtension?: 'docx' | 'csv' | 'xlsx' | 'zip';
          /** The save window's title; the kind of file when left out. */
          title?: string;
        }) => Promise<string | null>;
        /** T-143: true when the unload held by Audit Execution's question was a close (false: a reload). */
        takeCloseIntent?: () => Promise<boolean>;
      };
      gstzen: {
        login: (credentials: { username: string; password: string }) => Promise<any>;
        // Generic request handles most APIs now
        downloadGstr1: (downloadRequest: any, token: string) => Promise<any>;
        generateOtp: (requestData: any, token: string) => Promise<any>;
        establishSession: (requestData: any, token: string) => Promise<any>;
        request: (endpoint: string, method: string, data: any, token: string) => Promise<any>;
        validateGstins?: (gstinList: string, token: string) => Promise<any>;
        createGstin?: (gstinData: { gstin: string; name: string; taxpayer_type: 'REGULAR' | 'COMPOSITION' | 'ISD' }, token: string) => Promise<any>;
      };
      gstinLookup: {
        fetchDetails: (payload: { gstin: string; consentConfirmed: boolean }) => Promise<{
          success: boolean;
          error?: string;
          data?: {
            valid: boolean;
            name: string;
            taxpayerType:
              | 'REGULAR'
              | 'ISD'
              | 'TCS'
              | 'TDS'
              | 'NON_RESIDENT'
              | 'UN_BODIES'
              | 'TAX_RETURN_PREPARER'
              | 'TEMPORARY_ID'
              | null;
            message: string | null;
          };
        }>;
      };
      // ODBC methods
      odbcCheckConnection: () => Promise<{ success: boolean; isConnected?: boolean; error?: string }>;
      odbcTestConnection: (port?: string) => Promise<{ success: boolean; error?: string; driver?: string; sampleData?: any }>;
      odbcFetchTrialBalance: (fromDate?: string, toDate?: string) => Promise<{ success: boolean; error?: string; data?: any[]; companyName?: string }>;
      odbcFetchMonthWise: (fyStartYear: number, targetMonth: string) => Promise<{ success: boolean; error?: string; data?: { plLines: any[]; bsLines: any[]; months: string[]; fyStartYear: number; targetMonth: string } }>;
      odbcDisconnect: () => Promise<{ success: boolean; error?: string }>;
      // Opening Balance Matching methods
      odbcFetchOldTallyLedgers: () => Promise<{ success: boolean; error?: string; data?: any[] }>;
      odbcFetchNewTallyLedgers: () => Promise<{ success: boolean; error?: string; data?: any[] }>;
      odbcCompareOpeningBalances: (data: { oldData: any[]; newData: any[] }) => Promise<{
        success: boolean;
        error?: string;
        comparison?: {
          balanceMismatches: any[];
          nameMismatches: any[];
        };
        xml?: string;
      }>;
      // Month wise and GST methods
      odbcFetchMonthWiseData: (data: { fyStartYear: number; targetMonth: string }) => Promise<{
        success: boolean;
        error?: string;
        lines?: any[];
        months?: string[];
      }>;
      odbcFetchGSTNotFeeded: () => Promise<{
        success: boolean;
        error?: string;
        lines?: any[];
      }>;
      odbcFetchStockItems: () => Promise<{
        success: boolean;
        error?: string;
        items?: any[];
      }>;
      /** T-126: Help > Help Centre in the application menu; returns an unsubscribe function. */
      onOpenHelpCentre?: (listener: () => void) => () => void;
      onOpenAbout?: (listener: () => void) => () => void;
      // Financial Statement Review (FSG) module: fsg:* channels only
      fsg?: {
        invoke: (channel: string, ...args: unknown[]) => Promise<unknown>;
      };
    };
  }
}

export {};
