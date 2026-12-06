import { describe, expect, it } from 'vitest';
import { vaultCopyMessage } from './vaultCopy';

describe('vaultCopyMessage', () => {
  it('names the one file saved', () => {
    expect(vaultCopyMessage({ saved: [{ name: 'Report.pdf', id: '1' }], refused: [] })).toEqual({
      tone: 'success',
      title: 'Saved a copy to the Evidence Vault',
      description: 'Report.pdf',
    });
  });

  it('says "n files saved" and names every refusal once', () => {
    expect(vaultCopyMessage({ saved: [{ name: 'A.pdf', id: '1' }, { name: 'B.pdf', id: '2' }], refused: [] })).toMatchObject({
      tone: 'success',
      title: '2 files saved to the Evidence Vault',
    });
    const mixed = vaultCopyMessage({
      saved: [{ name: 'A.pdf', id: '1' }, { name: 'B.pdf', id: '2' }],
      refused: [
        { name: 'C.pdf', message: 'C.pdf is larger than 50 MB and cannot be added.' },
        { name: 'D.pdf', message: 'This assignment is closed.' },
      ],
    });
    expect(mixed).toEqual({
      tone: 'warning',
      title: '2 files saved to the Evidence Vault, 2 not saved',
      description: 'C.pdf is larger than 50 MB and cannot be added. D.pdf: This assignment is closed.',
    });
  });

  it('says nothing was saved when every file was refused, and nothing at all for no files', () => {
    expect(vaultCopyMessage({ saved: [], refused: [{ name: 'A.pdf', message: 'No.' }] })).toEqual({
      tone: 'error',
      title: 'Not saved to the Evidence Vault',
      description: 'A.pdf: No.',
    });
    expect(vaultCopyMessage({ saved: [], refused: [] })).toBeNull();
  });
});
