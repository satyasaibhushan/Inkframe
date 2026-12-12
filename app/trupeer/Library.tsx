import { useRef, useState } from 'react';
import {
  Plus,
  Search,
  FileText,
  ArrowUpFromLine,
  FolderOpen,
  Copy,
  Pencil,
  Trash2,
  Layers2,
  Download,
  Image as Photo,
  FileArchive,
  ChevronRight,
  LockKeyhole,
} from 'lucide-react';
import type { Revision } from '../../shared/markup';
import { title, type SaveImage } from './storage';
import { importFiles } from './import';

export function renamed(doc: Revision, name: string) {
  const heading = '# ' + name.trim();
  return {
    ...doc,
    markdown: /^# /.test(doc.markdown)
      ? doc.markdown.replace(/^# .*/, () => heading)
      : heading + '\n\n' + doc.markdown,
  };
}
type Props = {
  saveImage: SaveImage;
  label: string;
  exit: () => void;
  signedIn: boolean;
  documents: Revision[];
  open: (id: string) => void;
  create: () => void;
  save: (doc: Revision) => void;
  remove: (doc: Revision) => Promise<void>;
  pending: Set<string>;
};
export function Library({
  label,
  exit,
  signedIn,
  saveImage,
  documents,
  open,
  create,
  save,
  remove,
  pending,
}: Props) {
  const [search, query] = useState('');
  const [busy, progress] = useState('');
  const [drag, hover] = useState(false);
  const [error, warn] = useState('');
  const [action, setAction] = useState<{ doc: Revision; kind: 'Rename' | 'Delete' }>();
  const dialog = useRef<HTMLDialogElement>(null);
  const files = useRef<HTMLInputElement>(null),
    folder = useRef<HTMLInputElement>(null);
  const matches = documents.filter((doc) =>
    doc.markdown.toLowerCase().includes(search.trim().toLowerCase()),
  );
  async function load(input: File[]) {
    if (!input.length || busy) return;
    progress('Reading files…');
    warn('');
    try {
      const docs = await importFiles(input, progress, saveImage);
      docs.forEach(save);
      query('');
      if (docs.length === 1) open(docs[0]!.id);
    } catch (e) {
      warn(e instanceof Error ? e.message : 'Could not import the files.');
    } finally {
      progress('');
    }
  }
  function ask(doc: Revision, kind: 'Rename' | 'Delete') {
    setAction({ doc, kind });
    dialog.current?.showModal();
  }
  const pick = (e: React.ChangeEvent<HTMLInputElement>) => {
    void load(Array.from(e.target.files ?? []));
    e.target.value = '';
  };
  return (
    <main
      className="if-library"
      onDragOver={(e) => {
        e.preventDefault();
        hover(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) hover(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        hover(false);
        void load(Array.from(e.dataTransfer.files));
      }}
    >
      <header>
        <div className="mk-brand">
          <Layers2 />
          Inkframe
        </div>
        <span className="mk-grow" />
        <small>
          <LockKeyhole />
          {label}
        </small>
        <button onClick={exit} disabled={!!busy}>
          {signedIn ? 'Sign out' : 'Exit workspace'}
        </button>
      </header>
      <div className="if-content">
        <div className="if-heading">
          <div>
            <h1>My documents</h1>
            <p>Write in Markdown, annotate screenshots and export to PDF.</p>
          </div>
          <button className="mk-primary" title="New document" onClick={create}>
            <Plus />
            New document
          </button>
        </div>
        <section className={'if-drop ' + (drag ? 'if-over' : '')}>
          <div className="if-art">
            <FileText />
            <Photo />
          </div>
          <div>
            <h2>{busy || 'Bring your work into Inkframe'}</h2>
            <p>Drop Markdown or a ZIP here, or choose a folder with its images.</p>
          </div>
          <div className="if-choices">
            <button disabled={!!busy} onClick={() => files.current?.click()}>
              <ArrowUpFromLine />
              Import files
            </button>
            <button disabled={!!busy} onClick={() => folder.current?.click()}>
              <FolderOpen />
              Folder
            </button>
          </div>
          <input
            ref={files}
            hidden
            multiple
            type="file"
            accept=".md,.markdown,.zip,.png,.jpg,.jpeg,.webp"
            onChange={pick}
          />
          <input ref={folder} hidden multiple type="file" {...{ webkitdirectory: '' }} onChange={pick} />
        </section>
        {error && <p role="alert">{error}</p>}
        <div className="if-row">
          <h2>
            Documents <span>{documents.length}</span>
          </h2>
          <label>
            <Search />
            <input
              type="search"
              placeholder="Search documents"
              value={search}
              onChange={(e) => query(e.target.value)}
            />
          </label>
        </div>
        {!documents.length ? (
          <div className="if-empty">
            <FileArchive />
            <div>
              <h2>Try a sample project</h2>
              <p>Download three Markdown guides with screenshots, then import the ZIP above.</p>
            </div>
            <a href="/inkframe-samples.zip" download>
              <Download />
              Sample ZIP
            </a>
          </div>
        ) : !matches.length ? (
          <p>No documents match your search.</p>
        ) : (
          matches.map((doc) => {
            const images = doc.markdown.match(/!\[.*?\]\(/g)?.length ?? 0;
            return (
              <div className="if-item" key={doc.id}>
                <button className="if-entry" onClick={() => open(doc.id)}>
                  <FileText />
                  <span>
                    {title(doc)}
                    <small>
                      {pending.has(doc.id)
                        ? 'Saving…'
                        : images +
                          ' image' +
                          (images === 1 ? '' : 's') +
                          ' · ' +
                          doc.markdown.trim().split(/\s+/).filter(Boolean).length +
                          ' words'}
                    </small>
                  </span>
                  <ChevronRight />
                </button>
                <button title="Rename" onClick={() => ask(doc, 'Rename')}>
                  <Pencil />
                </button>
                <button
                  title="Duplicate"
                  onClick={() =>
                    save({
                      ...renamed(doc, 'Copy of ' + title(doc)),
                      id: crypto.randomUUID(),
                      version: 0,
                    })
                  }
                >
                  <Copy />
                </button>
                <button title="Delete" disabled={pending.has(doc.id)} onClick={() => ask(doc, 'Delete')}>
                  <Trash2 />
                </button>
              </div>
            );
          })
        )}
        {documents.length > 0 && (
          <a href="/inkframe-samples.zip" download>
            <Download />
            Download sample project
          </a>
        )}
      </div>
      <dialog ref={dialog} className="if-dialog">
        {action && (
          <form
            key={action.doc.id + action.kind}
            onSubmit={async (e) => {
              e.preventDefault();
              if (action.kind === 'Rename') {
                const name = String(new FormData(e.currentTarget).get('name')).trim();
                if (!name) return;
                save(renamed(action.doc, name));
              } else
                try {
                  await remove(action.doc);
                } catch (e) {
                  warn(String(e));
                }
              dialog.current?.close();
              setAction(undefined);
            }}
          >
            <h2>{action.kind} document</h2>
            {action.kind === 'Rename' ? (
              <>
                <p>The first heading is the document title.</p>
                <input
                  name="name"
                  aria-label="Document name"
                  autoFocus
                  required
                  defaultValue={title(action.doc)}
                />
              </>
            ) : (
              <p>Delete “{title(action.doc)}” and its saved versions? This cannot be undone.</p>
            )}
            <div>
              <button
                type="button"
                onClick={() => {
                  dialog.current?.close();
                  setAction(undefined);
                }}
              >
                Cancel
              </button>
              <button className="mk-primary">{action.kind}</button>
            </div>
          </form>
        )}
      </dialog>
    </main>
  );
}
