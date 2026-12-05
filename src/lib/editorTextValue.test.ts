import { describe, expect, it } from 'vitest';
import { isHtmlValue } from './editorTextValue';
import { plainTextToHtml } from './auditExecutionImport';

describe('isHtmlValue (the "&" corruption in the shared editor)', () => {
  it('reads what the editor emits as HTML, tag or no tag', () => {
    expect(isHtmlValue('R&amp;')).toBe(true);
    expect(isHtmlValue('R&amp;D costs')).toBe(true);
    expect(isHtmlValue('a &lt; b')).toBe(true);
    expect(isHtmlValue('x&nbsp;y')).toBe(true);
    expect(isHtmlValue('<div>x</div>')).toBe(true);
  });

  it('keeps genuinely plain text plain, so it is shown literally', () => {
    expect(isHtmlValue('R&D')).toBe(false);
    expect(isHtmlValue('a < b')).toBe(false);
    expect(isHtmlValue('')).toBe(false);
    expect(isHtmlValue('plain')).toBe(false);
  });

  it('keeps old plain text with a stray "<" and an entity-like string plain (shown literally)', () => {
    expect(isHtmlValue('a<b&amp;c')).toBe(false);
    expect(isHtmlValue('a <b &amp; c')).toBe(false);
    expect(isHtmlValue('<!-- c &amp; d')).toBe(false);
  });

  it('keeps imported text that looks like a tag literal (escaped, inside a <div>)', () => {
    const html = plainTextToHtml('<b> x </b>');
    expect(isHtmlValue(html)).toBe(true);
    expect(html).toBe('<div>&lt;b&gt; x &lt;/b&gt;</div>');
  });
});
