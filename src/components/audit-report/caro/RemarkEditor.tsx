import { useEffect, useRef } from 'react';
import { EditorContent, useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Underline from '@tiptap/extension-underline';
import TextAlign from '@tiptap/extension-text-align';
import Table from '@tiptap/extension-table';
import TableRow from '@tiptap/extension-table-row';
import TableHeader from '@tiptap/extension-table-header';
import TableCell from '@tiptap/extension-table-cell';
import { cn } from '@/lib/utils';
import { cleanRemark } from '@/lib/caroReport';

const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const formatTable = (t: { columns: string[]; note: string }) =>
  `<table><tbody><tr>${t.columns.map((c) => `<th><p>${escape(c)}</p></th>`).join('')}</tr>${`<tr>${'<td><p></p></td>'.repeat(t.columns.length)}</tr>`.repeat(2)}</tbody></table><p>${escape(t.note)}</p>`;

interface Props {
  html: string;
  onChange: (html: string) => void;
  label: string;
  readOnly?: boolean;
  table?: { columns: string[]; note: string };
}

/** The A/c Policy style editor for one remark. */
export function RemarkEditor({ html, onChange, label, readOnly = false, table }: Props) {
  const latest = useRef(onChange);
  latest.current = onChange;
  const last = useRef(html);
  const editor = useEditor({
    extensions: [
      StarterKit, Underline, TextAlign.configure({ types: ['heading', 'paragraph'] }),
      Table.configure({ resizable: false }), TableRow, TableHeader, TableCell,
    ],
    content: cleanRemark(html) || '<p></p>',
    editable: !readOnly,
    editorProps: { attributes: { 'aria-label': label, role: 'textbox', 'aria-multiline': 'true', class: 'min-h-[72px] outline-none' } },
    onUpdate: ({ editor: e }) => {
      last.current = e.getHTML();
      latest.current(last.current);
    },
  });

  // Text put in from outside (a default) is shown; the editor's own typing is not set back.
  useEffect(() => {
    if (!editor || html === last.current) return;
    last.current = html;
    editor.commands.setContent(cleanRemark(html) || '<p></p>', false);
  }, [editor, html]);
  useEffect(() => { editor?.setEditable(!readOnly, false); }, [editor, readOnly]);

  if (!editor) return null;
  const c = () => editor.chain().focus();
  const inTable = editor.can().deleteTable();
  const btn = (text: string, title: string, run: () => void, active = false) => (
    <button key={title} type="button" title={title} aria-label={title} aria-pressed={active}
      onMouseDown={(e) => e.preventDefault()} onClick={run}
      className={cn(
        'h-7 min-w-7 rounded px-1.5 text-xs font-medium text-foreground/80 hover:bg-muted hover:text-foreground',
        'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary',
        active && 'bg-primary/15 text-primary',
      )}>{text}</button>
  );
  const gap = (key: string) => <span key={key} aria-hidden="true" className="mx-1 h-4 w-px bg-border" />;

  return (
    <div className="overflow-hidden rounded-lg border bg-card focus-within:border-primary">
      {!readOnly && (
        <div role="toolbar" aria-label={`Format ${label}`} className="flex flex-wrap items-center gap-0.5 border-b bg-muted/50 px-2 py-1">
          {btn('B', 'Bold', () => c().toggleBold().run(), editor.isActive('bold'))}
          {btn('I', 'Italic', () => c().toggleItalic().run(), editor.isActive('italic'))}
          {btn('U', 'Underline', () => c().toggleUnderline().run(), editor.isActive('underline'))}
          {gap('a')}
          {btn('• List', 'Bullet list', () => c().toggleBulletList().run(), editor.isActive('bulletList'))}
          {btn('1. List', 'Numbered list', () => c().toggleOrderedList().run(), editor.isActive('orderedList'))}
          {btn('Justify', 'Justify', () => c().setTextAlign('justify').run(), editor.isActive({ textAlign: 'justify' }))}
          {gap('b')}
          {btn('Table', 'Insert table', () => c().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run())}
          {table && btn("Order's table", 'Insert the table given in the Order', () => c().insertContent(formatTable(table)).run())}
          {inTable && (
            <>
              {btn('+ Row', 'Add row', () => c().addRowAfter().run())}
              {btn('− Row', 'Delete row', () => c().deleteRow().run())}
              {btn('+ Column', 'Add column', () => c().addColumnAfter().run())}
              {btn('− Column', 'Delete column', () => c().deleteColumn().run())}
              {btn('Delete table', 'Delete table', () => c().deleteTable().run())}
            </>
          )}
        </div>
      )}
      <div className="max-h-[420px] overflow-auto px-3 py-2 text-sm leading-6 [&_ol]:list-decimal [&_ol]:pl-6 [&_p]:mb-1.5 [&_table]:my-2 [&_table]:w-full [&_table]:border-collapse [&_td]:border [&_td]:border-border [&_td]:px-2 [&_td]:py-1 [&_td]:align-top [&_th]:border [&_th]:border-border [&_th]:bg-muted [&_th]:px-2 [&_th]:py-1 [&_th]:!whitespace-normal [&_th]:text-left [&_td]:!whitespace-normal [&_ul]:list-disc [&_ul]:pl-6">
        <EditorContent editor={editor} />
      </div>
    </div>
  );
}
