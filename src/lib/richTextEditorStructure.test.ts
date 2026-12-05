// Review I-2 (Audit Execution fix round 1): auditExecution.css styles the shared rich-text editor from outside, by
// position: `.ae-sheet > :first-child` is the format bar and `.ae-sheet > div:last-child` holds the text area. If the
// editor's root children are reordered, wrapped or added to at either end, this test fails the build instead of the
// screen quietly breaking (a bar always shown, or a text area taken out of the flow).
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const source = readFileSync(new URL('../components/ui/rich-text-editor.tsx', import.meta.url), 'utf8');
const file = ts.createSourceFile('rich-text-editor.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);

type Element = ts.JsxElement | ts.JsxSelfClosingElement;

const tagOf = (node: Element) =>
  (ts.isJsxElement(node) ? node.openingElement.tagName : node.tagName).getText(file);
const attributesOf = (node: Element) =>
  (ts.isJsxElement(node) ? node.openingElement.attributes : node.attributes).properties;
const attributeText = (node: Element, name: string) => {
  const found = attributesOf(node).find((prop) => ts.isJsxAttribute(prop) && prop.name.getText(file) === name);
  return found && ts.isJsxAttribute(found) && found.initializer ? found.initializer.getText(file) : '';
};

/** The editor's root: the outer div whose class list starts with "rounded-md border". */
function findRoot(): ts.JsxElement | undefined {
  let root: ts.JsxElement | undefined;
  const visit = (node: ts.Node) => {
    if (!root && ts.isJsxElement(node) && tagOf(node) === 'div' && /rounded-md border/.test(attributeText(node, 'className'))) {
      root = node;
      return;
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return root;
}

/** What the root renders as its children, leaving out blank text. */
function childrenOf(root: ts.JsxElement): ts.JsxChild[] {
  return root.children.filter((child) => !(ts.isJsxText(child) && child.containsOnlyTriviaWhiteSpaces));
}

function hasTextbox(node: ts.Node): boolean {
  let found = false;
  const visit = (child: ts.Node) => {
    if (found) return;
    if ((ts.isJsxElement(child) || ts.isJsxSelfClosingElement(child)) && attributeText(child, 'role') === '"textbox"') {
      found = true;
      return;
    }
    ts.forEachChild(child, visit);
  };
  visit(node);
  return found;
}

describe('rich-text editor structure that auditExecution.css relies on', () => {
  it('has a root div with the format bar first and the text area last', () => {
    const root = findRoot();
    expect(root, 'the editor root (div.rounded-md.border) was not found').toBeDefined();
    const children = childrenOf(root!);
    expect(children.length).toBeGreaterThanOrEqual(2);

    const first = children[0];
    const last = children[children.length - 1];
    // Both ends are plain elements (an expression there could render nothing, or something else, first or last).
    expect(ts.isJsxElement(first) || ts.isJsxSelfClosingElement(first)).toBe(true);
    expect(ts.isJsxElement(last) || ts.isJsxSelfClosingElement(last)).toBe(true);

    // First: the format bar, a div holding the buttons, without the text area.
    expect(tagOf(first as Element)).toBe('div');
    expect(hasTextbox(first)).toBe(false);

    // Last: div.relative holding the role="textbox" text area.
    expect(tagOf(last as Element)).toBe('div');
    expect(attributeText(last as Element, 'className')).toMatch(/\brelative\b/);
    expect(hasTextbox(last)).toBe(true);
  });
});
