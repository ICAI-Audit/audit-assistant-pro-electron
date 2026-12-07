const { contextBridge, ipcRenderer } = require('electron');

// Auto-updater API mirrored from electron/auto-updater-preload.js
// (defined inline here to avoid dynamic requires in bundled preload)
const updaterApi = {
  /**
   * Manually check for updates
   * @returns {Promise<{success: boolean, updateAvailable: boolean, currentVersion: string, latestVersion?: string, error?: string}>}
   */
  checkForUpdates: () => ipcRenderer.invoke('updater:checkForUpdates'),

  /**
   * Get current app version and beta status
   * @returns {Promise<{version: string, isBeta: boolean}>}
   */
  getCurrentVersion: () => ipcRenderer.invoke('updater:getCurrentVersion'),

  /**
   * Trigger immediate restart for waiting update
   * @returns {Promise<void>}
   */
  restartForUpdate: () => ipcRenderer.invoke('updater:restartForUpdate'),

  /**
   * Listen for update events
   * Events:
   * - 'update:checking' - checking for updates started
   * - 'update:available' - {version, releaseNotes, releaseName, releaseDate}
   * - 'update:not-available' - {currentVersion}
   * - 'update:downloaded' - {version} - update ready to install
   * - 'update:progress' - {percent, transferred, total}
   * - 'update:deferred' - {version} - user postponed restart
   * - 'update:error' - {message}
   */
  onUpdateEvent: (channel, listener) => {
    // Validate channel to prevent listening to arbitrary events
    const validChannels = [
      'update:checking',
      'update:available',
      'update:not-available',
      'update:downloaded',
      'update:progress',
      'update:deferred',
      'update:error',
    ];

    if (validChannels.includes(channel)) {
      ipcRenderer.on(channel, listener);

      // Return unsubscribe function for cleanup
      return () => {
        ipcRenderer.removeListener(channel, listener);
      };
    } else {
      console.warn(`[SECURITY] Attempted to listen to invalid channel: ${channel}`);
    }
  },

  /**
   * Remove listener for update event
   */
  removeUpdateListener: (channel, listener) => {
    ipcRenderer.removeListener(channel, listener);
  },
};

// Expose protected methods that allow the renderer process to use
// the ipcRenderer without exposing the entire object
contextBridge.exposeInMainWorld('electronAPI', {
  // Add any IPC methods you need here
  platform: process.platform,
  // SQLite methods
  sqliteAuth: (payload) => ipcRenderer.invoke('sqlite-auth', payload),
  sqliteGetCurrentUser: () => ipcRenderer.invoke('sqlite-get-current-user'),
  sqliteQuery: (payload) => ipcRenderer.invoke('sqlite-query', payload),
  // DB-12: Admin-only permanent deletion of an archived engagement.
  engagementPermanentDelete: (engagementId) => ipcRenderer.invoke('engagement:permanent-delete', engagementId),
  permanentFile: {
    request: (payload) => ipcRenderer.invoke('permanent-file:request', payload),
  },
  // A1: add or edit a client through the main process.
  clients: {
    save: (payload) => ipcRenderer.invoke('clients:save', payload),
  },
  // T-139: Global Search (read-only).
  globalSearch: {
    search: (text) => ipcRenderer.invoke('search:global', { text }),
  },
  // T-141: Evidence Vault files linked at places of every module (rules in electron/evidence-links.cjs).
  evidenceLinks: {
    list: (payload) => ipcRenderer.invoke('evidence-links:list', payload),
    listExecution: (payload) => ipcRenderer.invoke('evidence-links:list-execution', payload),
    usage: (payload) => ipcRenderer.invoke('evidence-links:usage', payload),
    usageOf: (payload) => ipcRenderer.invoke('evidence-links:usage-of', payload),
    add: (payload) => ipcRenderer.invoke('evidence-links:add', payload),
    remove: (payload) => ipcRenderer.invoke('evidence-links:remove', payload),
    deleteCheck: (payload) => ipcRenderer.invoke('evidence-links:delete-check', payload),
    deleteFile: (payload) => ipcRenderer.invoke('evidence-links:delete-file', payload),
    openFile: (payload) => ipcRenderer.invoke('evidence-links:open-file', payload),
    filesAdded: () => ipcRenderer.invoke('evidence-links:files-added', {}),
    // A link added or removed, or a file deleted, in another window; returns the unsubscribe.
    onChanged: (listener) => {
      const relay = (_event, change) => listener(change);
      ipcRenderer.on('evidence-links:changed', relay);
      return () => ipcRenderer.removeListener('evidence-links:changed', relay);
    },
  },
  saveFile: async ({ bucket, path, buffer, mimeType }) => {
    // T-141: the Evidence Vault's 50 MB limit, early; the main process checks the bytes again (file-save).
    if (bucket === 'evidence' && Number(buffer?.byteLength) > 50 * 1024 * 1024) throw new Error('This file is larger than 50 MB and cannot be added.');
    const result = await ipcRenderer.invoke('file-save', { bucket, path, buffer, mimeType });
    if (!result?.success) {
      throw new Error(result?.error || 'File save failed');
    }
    return result.path;
  },
  getFilePath: async (bucket, path) => {
    const result = await ipcRenderer.invoke('file-get-path', bucket, path);
    if (!result?.success) {
      throw new Error(result?.error || 'File path lookup failed');
    }
    return result.path;
  },
  downloadFile: async (bucket, path) => {
    const result = await ipcRenderer.invoke('file-download', bucket, path);
    if (!result?.success) {
      throw new Error(result?.error || 'File download failed');
    }
    return { buffer: result.buffer, mimeType: result.mimeType };
  },
  deleteFile: async (bucket, path) => {
    const result = await ipcRenderer.invoke('file-delete', bucket, path);
    if (!result?.success) {
      throw new Error(result?.error || 'File delete failed');
    }
    return true;
  },
  rollbackEvidenceUpload: async (evidenceId) => {
    const result = await ipcRenderer.invoke('evidence-upload-rollback', evidenceId);
    if (!result?.success) {
      throw new Error(result?.error || 'Evidence upload rollback failed');
    }
    return true;
  },
  app: {
    exportFile: async ({ defaultFilename, buffer, mimeType, showSaveDialog, fileExtension, title }) => {
      const result = await ipcRenderer.invoke('app:exportFile', { defaultFilename, buffer, mimeType, showSaveDialog, fileExtension, title });
      if (!result?.success) {
        if (result?.canceled) return null;
        throw new Error(result?.error || 'File export failed');
      }
      return result.path;
    },
    // T-143 (lane A): true when the unload held by Audit Execution's question was a close (else it was a reload).
    takeCloseIntent: () => ipcRenderer.invoke('app:takeCloseIntent'),
  },
  gstzen: {
    login: (credentials) => ipcRenderer.invoke('gstzen-login', credentials),
    generateOtp: (data, token) => ipcRenderer.invoke('gstzen-generate-otp', { data, token }),
    establishSession: (data, token) => ipcRenderer.invoke('gstzen-establish-session', { data, token }),
    downloadGstr1: (data, token) => ipcRenderer.invoke('gstzen-download-gstr1', { data, token }),
    request: (endpoint, method, data, token) => ipcRenderer.invoke('gstzen-api-request', { endpoint, method, data, token }),
  },
  gstinLookup: {
    fetchDetails: (payload) => ipcRenderer.invoke('gstin:lookup-details', payload),
  },
  // Auto-updater API, consumed by useAutoUpdater hook
  updater: updaterApi,
  // Example: send a message to main process
  send: (channel, data) => {
    const validChannels = ['toMain'];
    if (validChannels.includes(channel)) {
      ipcRenderer.send(channel, data);
    }
  },
  // Example: receive a message from main process
  receive: (channel, func) => {
    const validChannels = ['fromMain'];
    if (validChannels.includes(channel)) {
      ipcRenderer.on(channel, (event, ...args) => func(...args));
    }
  },
  // ODBC methods
  odbcCheckConnection: () => ipcRenderer.invoke('odbc-check-connection'),
  odbcTestConnection: (port) => ipcRenderer.invoke('odbc-test-connection', port),
  odbcFetchTrialBalance: (fromDate, toDate) => ipcRenderer.invoke('odbc-fetch-trial-balance', fromDate, toDate),
  odbcFetchMonthWise: (fyStartYear, targetMonth) => ipcRenderer.invoke('odbc-fetch-month-wise', fyStartYear, targetMonth),
  odbcDisconnect: () => ipcRenderer.invoke('odbc-disconnect'),
  // Opening Balance Matching methods
  odbcFetchOldTallyLedgers: () => ipcRenderer.invoke('odbc-fetch-old-tally-ledgers'),
  odbcFetchNewTallyLedgers: () => ipcRenderer.invoke('odbc-fetch-new-tally-ledgers'),
  odbcCompareOpeningBalances: (data) => ipcRenderer.invoke('odbc-compare-opening-balances', data),
  // Month wise and GST methods
  odbcFetchMonthWiseData: (data) => ipcRenderer.invoke('odbc-fetch-month-wise-data', data),
  odbcFetchGSTNotFeeded: () => ipcRenderer.invoke('odbc-fetch-gst-not-feeded'),
  // Stock Items methods
  odbcFetchStockItems: () => ipcRenderer.invoke('odbc-fetch-stock-items'),
  // Ledger Analysis - read-only Tally HTTP XML export (masters + day book)
  // Create Client - read-only Tally company profile to pre-fill the form (after the user allows Tally access)
  clientTally: {
    companies: (opts) => ipcRenderer.invoke('ledger-analysis:tally-companies', opts),
    companyProfile: (opts) => ipcRenderer.invoke('clients:tally-company-profile', opts),
  },
  // T-126: Help > Help Centre in the application menu asks the renderer to open /help. No data either way.
  onOpenHelpCentre: (cb) => {
    const listener = () => cb();
    ipcRenderer.on('help:open-help-centre', listener);
    return () => ipcRenderer.removeListener('help:open-help-centre', listener);
  },
  onOpenAbout: (cb) => {
    const listener = () => cb();
    ipcRenderer.on('help:open-about', listener);
    return () => ipcRenderer.removeListener('help:open-about', listener);
  },
  ledgerAnalysis: {
    tallyCompanies: (opts) => ipcRenderer.invoke('ledger-analysis:tally-companies', opts),
    tallyFetch: (opts) => ipcRenderer.invoke('ledger-analysis:tally-fetch', opts),
    onProgress: (cb) => {
      const listener = (_event, p) => cb(p);
      ipcRenderer.on('ledger-analysis:progress', listener);
      return () => ipcRenderer.removeListener('ledger-analysis:progress', listener);
    },
  },
  // Financial Statement Review (FSG) module. Every fsg:* channel is checked in
  // the main process (electron/fsg/authorization.js); this bridge only limits
  // the renderer to that channel family.
  fsg: {
    invoke: (channel, ...args) => {
      if (typeof channel !== 'string' || !/^fsg:[A-Za-z0-9:_-]+$/.test(channel)) {
        return Promise.reject(new Error('Invalid Financial Statement Review request.'));
      }
      return ipcRenderer.invoke(channel, ...args);
    },
  },
});

// Log when preload script is loaded
console.log('Preload script loaded');
