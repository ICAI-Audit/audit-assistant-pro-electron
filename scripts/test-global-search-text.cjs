'use strict';

// Global Search part 2: the HTML to plain text and snippet helpers of electron/global-search-text.cjs.

const assert = require('node:assert/strict');
const test = require('node:test');
const { plainText, pageText, snippet } = require('../electron/global-search-text.cjs');

test('plainText drops tags and keeps words split by a tag together', () => {
  assert.equal(plainText('<p>Checked <strong>bank</strong> reconciliation</p>'), 'Checked bank reconciliation');
  assert.equal(plainText('recon<b>ciliation</b>'), 'reconciliation');
  assert.equal(plainText('<div><p><span>a<i>b</i></span></p></div>'), 'ab');
  assert.equal(plainText('<a href="x?a=1&b=2" title="a > b">link</a>'), 'link');
});

test('plainText turns <br> and block ends into a space', () => {
  assert.equal(plainText('one<br>two<br/>three<BR />four'), 'one two three four');
  assert.equal(plainText('<p>one</p><p>two</p>'), 'one two');
  assert.equal(plainText('<ul><li>a</li><li>b</li></ul><h2>c</h2><div>d</div>'), 'a b c d');
  assert.equal(plainText('<table><tr><td>x</td><td>y</td></tr></table>'), 'x y');
});

test('plainText drops style and script blocks with their text', () => {
  assert.equal(plainText('<style>p { color: red }</style><p>shown</p>'), 'shown');
  assert.equal(plainText('a<script type="x">var s = "<p>hidden</p>";</script>b'), 'a b');
  assert.equal(plainText('<STYLE>x{}</STYLE>text'), 'text');
});

test('plainText decodes entities once', () => {
  assert.equal(plainText('a&nbsp;b &amp; c &lt;d&gt; &quot;e&quot; f&#39;s'), 'a b & c <d> "e" f\'s');
  assert.equal(plainText('&#8377;100 &#x20B9;200 &#X20b9;300'), '₹100 ₹200 ₹300');
  assert.equal(plainText('&amp;lt;'), '&lt;');
  assert.equal(plainText('&lt;p&gt;not a tag&lt;/p&gt;'), '<p>not a tag</p>');
  assert.equal(plainText('&#99999999999; &unknown; &#xZZ;'), '&#99999999999; &unknown; &#xZZ;');
});

test('plainText passes plain text through and collapses whitespace', () => {
  assert.equal(plainText('Just a plain note.'), 'Just a plain note.');
  assert.equal(plainText('  a \n\t b  \r\n c '), 'a b c');
  assert.equal(plainText('x < y and y > z'), 'x < y and y > z');
  assert.equal(plainText('5 <6 and 7> 3'), '5 <6 and 7> 3');
});

test('plainText of nothing is empty', () => {
  assert.equal(plainText(null), '');
  assert.equal(plainText(undefined), '');
  assert.equal(plainText(''), '');
  assert.equal(plainText('<p></p><br>'), '');
  assert.equal(plainText(0), '0');
});

const LONG = Array.from({ length: 60 }, (_, i) => `word${i}`).join(' ');

test('snippet returns short text unchanged', () => {
  assert.equal(snippet('Short text here', ['text']), 'Short text here');
  assert.equal(snippet('', ['x']), '');
});

test('snippet around a match at the start, middle and end', () => {
  const start = snippet(LONG, ['word0']);
  assert.ok(start.startsWith('word0 '));
  assert.ok(start.endsWith('…'));
  assert.ok(!start.startsWith('…'));

  const middle = snippet(LONG, ['word30']);
  assert.ok(middle.includes('word30'));
  assert.ok(middle.startsWith('…') && middle.endsWith('…'));

  const end = snippet(LONG, ['word59']);
  assert.ok(end.includes('word59'));
  assert.ok(end.startsWith('…'));
  assert.ok(!end.endsWith('…'));
  for (const s of [start, middle, end]) assert.ok(s.length <= 120, s.length);
});

test('snippet is case-insensitive and uses the first matching word', () => {
  assert.ok(snippet(LONG, ['WORD30']).includes('word30'));
  assert.ok(snippet(LONG, ['nothere', 'word45']).includes('word45'));
  assert.ok(snippet(LONG, ['word50', 'word10']).includes('word10'));
});

test('snippet with no match is the beginning of the text', () => {
  const s = snippet(LONG, ['zzz']);
  assert.ok(s.startsWith('word0 word1 '));
  assert.ok(s.endsWith('…'));
  assert.ok(s.length <= 121);
  assert.equal(snippet('short', ['zzz']), 'short');
});

test('snippet is never longer than max plus the ellipses and cuts at word boundaries', () => {
  for (const max of [20, 50, 120]) {
    for (const word of ['word0', 'word17', 'word59', 'zzz']) {
      const s = snippet(LONG, [word], max);
      assert.ok(s.length <= max + 2, `${max} ${word} ${s.length}`);
      const inner = s.replace(/^…/, '').replace(/…$/, '');
      for (const part of inner.split(' ')) assert.match(part, /^word\d+$/, `${max} ${word} ${part}`);
    }
  }
  const unbroken = 'x'.repeat(500);
  assert.ok(snippet(unbroken, ['x'], 120).length <= 122);
});

test('plainText is linear on hostile input (1 MB each)', () => {
  const MB = 1024 * 1024;
  const inputs = {
    brs: '<br'.repeat(Math.ceil(MB / 3)),
    lts: 'a<b '.repeat(Math.ceil(MB / 4)),
    quotes: '<a "'.repeat(Math.ceil(MB / 4)),
    comments: '<!--'.repeat(Math.ceil(MB / 4)),
    scripts: '<script>'.repeat(Math.ceil(MB / 8)),
    tagsWithOneGt: `${'<p class="x'.repeat(Math.ceil(MB / 11))}>`,
  };
  for (const [name, input] of Object.entries(inputs)) {
    const started = process.hrtime.bigint();
    const out = plainText(input);
    const ms = Number(process.hrtime.bigint() - started) / 1e6;
    assert.ok(ms < 200, `${name} took ${ms} ms`);
    assert.ok(out.length <= 65536 * 2, name);
  }
  assert.equal(plainText('a<b c'), 'a<b c');
  assert.equal(plainText('x<br'), 'x<br');
});

test('plainText cuts a column to 64 KB', () => {
  const text = plainText(`${'a'.repeat(65536)}TAIL`);
  assert.equal(text.length, 65536);
  assert.ok(!text.includes('TAIL'));
});

test('snippet finds the word when lower-casing changes the length', () => {
  const text = `${'İ '.repeat(100)}the target word is here ${'x '.repeat(100)}`;
  const s = snippet(text, ['target']);
  assert.ok(s.includes('target'), s);
  assert.ok(s.length <= 120);
});

test('the 1 MB unclosed comment input is fast', () => {
  const input = '<!--'.repeat(262144);
  const started = process.hrtime.bigint();
  plainText(input);
  pageText(input);
  const ms = Number(process.hrtime.bigint() - started) / 1e6;
  console.log(`1 MB of "<!--": ${ms.toFixed(1)} ms`);
  assert.ok(ms < 200, String(ms));
  assert.equal(plainText('a <!-- b'), 'a <!-- b');
  assert.equal(plainText('a <!-- b --> c'), 'a c');
});

test('a cut column loses a lone high surrogate and an unfinished tag at the end', () => {
  const cutAtTag = 'x'.repeat(65530) + '<strong class="a';
  assert.equal(plainText(cutAtTag), 'x'.repeat(65530));
  assert.ok(!plainText(cutAtTag).includes('<'));
  const surrogate = 'x'.repeat(65535) + '😀';
  const out = plainText(surrogate);
  assert.equal(out.length, 65535);
  assert.ok(!/[�-�]$/.test(out));
  // a column that is not cut keeps a trailing "<"
  assert.equal(plainText('a <b'), 'a <b');
  assert.equal(plainText('x'.repeat(65530) + '<b>ok</b>'), 'x'.repeat(65530) + 'ok');
});

test('the closing style tag is found on the original text', () => {
  assert.equal(plainText('İİİ <style>p{}</STYLE>shown'), 'İİİ shown');
  assert.equal(plainText('İ<script>x</SCRIPT> after'), 'İ after');
});

test('pageText follows the Audit Execution page rule', () => {
  assert.equal(pageText('<p>Tom &amp; Jerry</p>'), 'Tom &amp; Jerry');
  assert.equal(pageText('a&nbsp;b'), 'a b');
  assert.equal(pageText('x < y and y > z'), 'x  z');
  assert.equal(pageText('a < b'), 'a < b');
  assert.equal(pageText(null), '');
  assert.equal(pageText('<b' + String.fromCharCode(10) + '>bold</b>'), 'bold');
});

test('a cut inside a tag with a quoted ">" drops the whole tag', () => {
  const half = 'x'.repeat(65520) + '<a title="x>y" href="abc';
  const out = plainText(half);
  assert.equal(out, 'x'.repeat(65520));
  const ok = plainText('x'.repeat(100) + '<a title="x>y">kept</a> tail');
  assert.ok(ok.endsWith('kept tail'));
  assert.ok(!pageText('x'.repeat(65520) + '<a title="x>y" href="abc').includes('<a'));
});
