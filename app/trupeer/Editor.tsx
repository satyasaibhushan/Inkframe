import { createContext, useContext, useEffect, useRef, useState } from 'react';
import {
  EditorContent,
  NodeViewWrapper,
  ReactNodeViewRenderer,
  useEditor,
  useEditorState,
  type NodeViewProps,
  type Editor,
} from '@tiptap/react';
import { BubbleMenu } from '@tiptap/react/menus';
import StarterKit from '@tiptap/starter-kit';
import Image from '@tiptap/extension-image';
import { TableKit } from '@tiptap/extension-table';
import TaskList from '@tiptap/extension-task-list';
import TaskItem from '@tiptap/extension-task-item';
import { Markdown } from '@tiptap/markdown';
import {
  Bold,
  Italic,
  Code,
  Quote,
  List,
  ListOrdered,
  Link2,
  ImagePlus,
  Table2,
  Undo2,
  Redo2,
  Heading1,
  Heading2,
  SquarePen,
  BetweenHorizontalStart,
  BetweenVerticalStart,
  Trash2,
  FileDown,
  SquareCode,
} from 'lucide-react';
import { bitmap, paint, original } from './render';
import type { SaveImage } from './storage';
import type { Revision, Edit } from '../../shared/markup';
import type { Snapshot } from './pdf.worker';
const context = createContext<{ edits: Revision['edits']; open: (src: string) => void }>({
  edits: {},
  open: () => {},
});
export function Picture({ src, edit }: { src: string; edit?: Edit }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    bitmap(src)
      .then((image) => {
        if (active && ref.current) {
          const surface = new OffscreenCanvas(1, 1);
          paint(surface, image, edit ?? original);
          ref.current.width = surface.width;
          ref.current.height = surface.height;
          ref.current.getContext('2d', { willReadFrequently: true })!.drawImage(surface, 0, 0);
        }
        image.close();
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [src, edit]);
  return failed ? <span>Image unavailable. Upload a local copy.</span> : <canvas ref={ref} />;
}
function Screenshot({ node, selected }: NodeViewProps) {
  const { edits, open } = useContext(context);
  const src: string = node.attrs.src;
  return (
    <NodeViewWrapper className={'mk-image ' + (selected ? 'mk-selected' : '')} contentEditable={false}>
      <button type="button" aria-label={'Edit ' + node.attrs.alt} onClick={() => open(src)}>
        <Picture src={src} edit={edits[src]} />
        <span className="mk-edit">
          <SquarePen />
          Edit image
        </span>
      </button>
    </NodeViewWrapper>
  );
}
const extensions = [
  StarterKit.configure({ link: { openOnClick: false, markdownLinks: true }, underline: false }),
  Markdown,
  TableKit,
  TaskList,
  TaskItem.configure({ nested: true }),
  Image.extend({
    addNodeView() {
      return ReactNodeViewRenderer(Screenshot);
    },
  }),
];
// On Enter, let the same Markdown parser that opens files validate a typed table.
function completeTable(editor: Editor) {
  const { selection, doc } = editor.state;
  const { $from } = selection;
  if (
    !selection.empty ||
    $from.depth !== 1 ||
    $from.parent.type.name !== 'paragraph' ||
    $from.parentOffset !== $from.parent.content.size
  )
    return false;
  const separator = $from.parent.textContent.trim();
  if (!separator.includes('|') || !/^\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?$/.test(separator)) return false;
  const header = doc.resolve($from.before()).nodeBefore;
  if (header?.type.name !== 'paragraph' || !header.textContent.includes('|')) return false;
  const columns = separator.split('|').filter((part) => part.trim()).length;
  const source = [header.textContent, separator, '|' + '   |'.repeat(columns)].join('\n');
  const table = editor.markdown?.parse(source).content?.[0];
  if (table?.type !== 'table') return false;
  const from = $from.before() - header.nodeSize;
  const firstRow = editor.schema.nodeFromJSON(table).firstChild;
  if (!firstRow) return false;
  // Enter the first paragraph of the first body cell.
  const cursor = from + firstRow.nodeSize + 4;
  return editor
    .chain()
    .insertContentAt({ from, to: $from.after() }, table)
    .setTextSelection(cursor)
    .run();
}

function Tools({ editor, upload }: { editor: Editor; upload: () => void }) {
  const active = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      undo: e.can().undo(),
      redo: e.can().redo(),
      table: e.isActive('table'),
      marks: [
        'bold',
        'italic',
        'code',
        'bulletList',
        'orderedList',
        'blockquote',
        'link',
        'codeBlock',
      ].filter((m) => e.isActive(m)),
    }),
  });
  const chain = () => editor.chain().focus();
  function link() {
    const url = prompt('Link URL', editor.getAttributes('link').href ?? 'https://');
    if (url === null) return;
    if (!url) chain().extendMarkRange('link').unsetLink().run();
    else if (editor.state.selection.empty && !editor.isActive('link'))
      chain()
        .insertContent({ type: 'text', text: url, marks: [{ type: 'link', attrs: { href: url } }] })
        .run();
    else chain().extendMarkRange('link').setLink({ href: url }).run();
  }
  const items: [string, typeof Bold, () => void, string?, boolean?][] = [
    ['Undo', Undo2, () => chain().undo().run(), '', !active.undo],
    ['Redo', Redo2, () => chain().redo().run(), '', !active.redo],
    ['Heading 1', Heading1, () => chain().toggleHeading({ level: 1 }).run()],
    ['Heading 2', Heading2, () => chain().toggleHeading({ level: 2 }).run()],
    ['Bold', Bold, () => chain().toggleBold().run(), 'bold'],
    ['Italic', Italic, () => chain().toggleItalic().run(), 'italic'],
    ['Link', Link2, link, 'link'],
    ['Inline code', Code, () => chain().toggleCode().run(), 'code'],
    ['Bullet list', List, () => chain().toggleBulletList().run(), 'bulletList'],
    ['Numbered list', ListOrdered, () => chain().toggleOrderedList().run(), 'orderedList'],
    ['Quote', Quote, () => chain().toggleBlockquote().run(), 'blockquote'],
    ['Code block', SquareCode, () => chain().toggleCodeBlock().run(), 'codeBlock'],
    ['Insert table', Table2, () => chain().insertTable({ rows: 3, cols: 3 }).run()],
    ['Insert image', ImagePlus, upload],
  ];
  if (active.table)
    items.push(
      ['Add row', BetweenHorizontalStart, () => chain().addRowAfter().run()],
      ['Add column', BetweenVerticalStart, () => chain().addColumnAfter().run()],
      ['Delete table', Trash2, () => chain().deleteTable().run()],
    );
  return (
    <div className="mk-tools" onMouseDown={(e) => e.preventDefault()}>
      {items.map(([name, Icon, action, mark, disabled]) => (
        <button
          key={name}
          title={name}
          aria-label={name}
          disabled={disabled}
          aria-pressed={mark ? active.marks.includes(mark) : undefined}
          onClick={action}
        >
          <Icon />
        </button>
      ))}
    </div>
  );
}
type Props = {
  saveImage: SaveImage;
  doc: Revision;
  change: (md: string) => void;
  open: (src: string) => void;
  exportPdf: (s: Snapshot) => void;
  readOnly: boolean;
};
export function EditorPane({ saveImage, doc, change, open, exportPdf, readOnly }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const [message, setMessage] = useState('');
  async function insert(files: File[], position?: number) {
    if (!editor || readOnly || !files.length) return;
    setMessage('Adding image…');
    const current = editor;
    let pos = position ?? current.state.selection.from;
    const track = ({ transaction }: { transaction: import('@tiptap/pm/state').Transaction }) => {
      pos = transaction.mapping.map(pos);
    };
    current.on('transaction', track);
    try {
      for (const file of files) {
        if (!/^image\/(png|jpeg|webp)$/.test(file.type) || file.size > 4194304)
          throw Error('Choose PNG, JPEG or WebP up to 4 MB.');
        const source = await createImageBitmap(file);
        source.close();
        const src = await saveImage(file);
        if (current.isDestroyed) return;
        current
          .chain()
          .focus(pos)
          .setImage({ src, alt: file.name.replace(/[\[\]\\]/g, '') || 'Screenshot' })
          .run();
      }
      setMessage('');
    } catch (err) {
      setMessage(String(err));
    } finally {
      current.off('transaction', track);
    }
  }
  const editor: Editor | null = useEditor({
    extensions,
    immediatelyRender: false,
    content: doc.markdown,
    contentType: 'markdown',
    editable: !readOnly,
    onUpdate: ({ editor }) => change(editor.getMarkdown()),
    editorProps: {
      handleKeyDown: (_, event) =>
        Boolean(
          editor &&
          event.key === 'Enter' &&
          !event.shiftKey &&
          !event.isComposing &&
          completeTable(editor),
        ),
      handlePaste: (_, e) => {
        const files = Array.from(e.clipboardData?.files ?? []);
        if (files.length) {
          void insert(files);
          return true;
        }
        const plain = e.clipboardData?.getData('text/plain');
        if (
          plain &&
          /(^#{1,6} |^\|.+\||^```|\*\*.+\*\*|\[.+\]\(.+\))/m.test(plain) &&
          !editor?.isActive('codeBlock')
        ) {
          editor?.commands.insertContent(plain, { contentType: 'markdown' });
          return true;
        }
        return false;
      },
      handleDrop: (view, e) => {
        const files = Array.from(e.dataTransfer?.files ?? []);
        if (!files.length) return false;
        void insert(files, view.posAtCoords({ left: e.clientX, top: e.clientY })?.pos);
        return true;
      },
    },
  });
  if (!editor) return null;
  return (
    <context.Provider value={{ edits: doc.edits, open }}>
      <div className="mk-bar">
        {!readOnly && <Tools editor={editor} upload={() => input.current?.click()} />}
        <button
          className="mk-primary"
          onClick={() => exportPdf({ doc: editor.getJSON(), edits: doc.edits })}
        >
          <FileDown />
          Export PDF
        </button>
      </div>
      <input
        hidden
        type="file"
        multiple
        ref={input}
        accept="image/png,image/jpeg,image/webp"
        onChange={(e) => {
          void insert(Array.from(e.target.files ?? []));
          e.target.value = '';
        }}
      />
      {message && <button onClick={() => setMessage('')}>{message}</button>}
      {!readOnly && (
        <BubbleMenu
          editor={editor}
          shouldShow={({ editor }) =>
            !editor.state.selection.empty && !editor.isActive('image') && !editor.isActive('codeBlock')
          }
        >
          <div className="if-bubble" onMouseDown={(e) => e.preventDefault()}>
            <button title="Bold selection" onClick={() => editor.chain().focus().toggleBold().run()}>
              <Bold />
            </button>
            <button title="Italic selection" onClick={() => editor.chain().focus().toggleItalic().run()}>
              <Italic />
            </button>
            <button title="Code selection" onClick={() => editor.chain().focus().toggleCode().run()}>
              <Code />
            </button>
          </div>
        </BubbleMenu>
      )}
      <div className="mk-scroll">
        <EditorContent editor={editor} />
      </div>
    </context.Provider>
  );
}
