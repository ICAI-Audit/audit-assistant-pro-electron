const PREFIX = { pack: 'Audit_Report', main: 'Main_Report', caro: 'CARO_2020' } as const;

export function reportFileName(
  kind: 'pack' | 'main' | 'caro',
  clientName: string,
  financialYear: string,
  ext: 'pdf' | 'docx',
): string {
  const year = (financialYear ?? '').replace(/^\s*FY\s*/i, '').replace(/[^A-Za-z0-9-]+/g, '');
  const client = (clientName ?? '').replace(/[^A-Za-z0-9-]+/g, '_').replace(/^_+|_+$/g, '') || 'Client';
  return `${PREFIX[kind]}_${client}_FY${year}.${ext}`;
}
