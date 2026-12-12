'use client';
import { useEffect, useRef, useState } from 'react';
import {
  Layers2,
  History,
  Plus,
  FileText,
  PanelLeft,
  CloudCheck,
  Download,
  X,
  LoaderCircle,
} from 'lucide-react';
import type { Revision } from '../../shared/markup';
import { Studio } from './Studio';
import { EditorPane, Picture } from './Editor';
import { Library as Documents } from './Library';
import { ArrowLeft } from 'lucide-react';
import { Access } from './Access';
import { openWorkspace, title } from './storage';
import { original, localImage } from './render';
import type { Snapshot } from './pdf.worker';

type Job = { id: string; name: string; url?: string; error?: string };
function useExports() {
  const [jobs, set] = useState<Job[]>([]);
  const queue = useRef<{ id: string; snapshot: Snapshot }[]>([]);
  const running = useRef<Worker | null>(null);
  const urls = useRef(new Set<string>());
  useEffect(
    () => () => {
      running.current?.terminate();
      urls.current.forEach((url) => URL.revokeObjectURL(url));
    },
    [],
  );
  function run() {
    if (running.current) return;
    const task = queue.current.shift();
    if (!task) return;
    const worker = new Worker(new URL('./pdf.worker.ts', import.meta.url));
    running.current = worker;
    function finish(result: Blob | string) {
      worker.terminate();
      running.current = null;
      const url = typeof result === 'string' ? undefined : URL.createObjectURL(result);
      if (url) urls.current.add(url);
      set((list) =>
        list.map((j) =>
          j.id === task!.id ? { ...j, url, error: typeof result === 'string' ? result : undefined } : j,
        ),
      );
      run();
    }
    worker.onmessage = (e) => finish(e.data);
    worker.onerror = (e) => finish(e.message || 'Export failed');
    worker.postMessage(task.snapshot);
  }
  function add(snapshot: Snapshot, name: string) {
    const id = crypto.randomUUID();
    set((list) => [{ id, name }, ...list]);
    queue.current.push({ id, snapshot });
    run();
  }
  function dismiss(job: Job) {
    if (job.url) {
      URL.revokeObjectURL(job.url);
      urls.current.delete(job.url);
    }
    set((list) => list.filter((j) => j !== job));
  }
  return { jobs, add, dismiss };
}
type Version = Revision & { created: string };
type Library = Awaited<ReturnType<typeof openWorkspace>>;
export default function Workspace() {
  const [library, setLibrary] = useState<Library>();
  return library ? (
    <Desk library={library} leave={() => setLibrary(undefined)} />
  ) : (
    <Access enter={setLibrary} />
  );
}
function Desk({ library, leave }: { library: Library; leave: () => void }) {
  const { docs, prefix, store, identity } = library;
  const signedIn = typeof identity !== 'string';
  const label = signedIn
    ? identity.email
    : identity === 'guest'
      ? 'Guest · Saved in this browser'
      : 'Previous browser workspace';
  const [id, setId] = useState(localStorage.getItem(prefix + 'active-id') || '');
  const [side, toggle] = useState(window.innerWidth > 800);
  const [, refresh] = useState(0);
  const [image, setImage] = useState('');
  const [versions, setVersions] = useState<Version[]>();
  const [preview, inspect] = useState<Version>();
  const [error, warn] = useState('');
  const [generation, bump] = useState(0);
  const pending = useRef(new Set<string>());
  const saving = useRef(new Set<string>());
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const exports = useExports();
  const current = docs.get(id)!;
  const view = preview ?? current;
  const redraw = () => refresh((n) => n + 1);
  async function flush(key: string) {
    if (saving.current.has(key) || !pending.current.has(key)) return;
    saving.current.add(key);
    try {
      while (pending.current.has(key)) {
        const sent = docs.get(key)!;
        const { version } = await store.save(sent);
        const latest = docs.get(key)!;
        docs.set(key, { ...latest, version });
        if (latest === sent) {
          pending.current.delete(key);
          localStorage.removeItem(prefix + key);
        } else localStorage.setItem(prefix + key, JSON.stringify(docs.get(key)));
      }
    } catch (e) {
      warn(String(e));
    } finally {
      saving.current.delete(key);
      redraw();
    }
  }
  function update(doc: Revision) {
    docs.set(doc.id, doc);
    pending.current.add(doc.id);
    try {
      localStorage.setItem(prefix + doc.id, JSON.stringify(doc));
    } catch {
      warn('Local recovery storage is full. Keep this tab open until saved.');
    }
    clearTimeout(timers.current.get(doc.id));
    timers.current.set(
      doc.id,
      setTimeout(() => void flush(doc.id), 420),
    );
    redraw();
  }
  useEffect(() => {
    for (const doc of docs.values()) if (doc.version === 0 || library.pending.includes(doc)) update(doc);
  }, []);
  function choose(key: string) {
    if (current) void flush(current.id);
    setId(key);
    localStorage.setItem(prefix + 'active-id', key);
    setVersions(undefined);
    inspect(undefined);
    warn('');
    if (window.innerWidth <= 800) toggle(false);
  }
  function create(copy = false) {
    const id = crypto.randomUUID();
    const doc = {
      id,
      version: 0,
      markdown: copy ? current.markdown : '',
      edits: copy ? current.edits : {},
    };
    update(doc);
    choose(id);
  }
  async function history() {
    if (versions) {
      setVersions(undefined);
      inspect(undefined);
      return;
    }
    await flush(current.id);
    try {
      setVersions(await store.history(current.id));
    } catch (e) {
      warn(String(e));
    }
  }
  async function remove(doc: Revision) {
    await store.remove(doc);
    docs.delete(doc.id);
    localStorage.removeItem(prefix + doc.id);
    redraw();
  }
  async function exit() {
    if (pending.current.size) {
      await Promise.all([...pending.current].map(flush));
      if (pending.current.size) return;
    }
    if (signedIn) {
      try {
        const response = await fetch('/api/trupeer/auth/logout', { method: 'POST' });
        if (!response.ok) throw Error();
      } catch {
        warn('Could not sign out. Please try again.');
        return;
      }
    }
    sessionStorage.removeItem('inkframe-mode');
    leave();
  }
  const shots = [...(view?.markdown ?? '').matchAll(/!\[(.*?)\]\(([^ )]+)/g)].filter((m) =>
    localImage(m[2]!),
  );
  const keys = [...docs.keys()];
  return (
    <div className={'mk ' + (side ? 'mk-open' : '')}>
      {!current ? (
        <Documents
          label={label}
          signedIn={signedIn}
          exit={exit}
          saveImage={store.image}
          documents={[...docs.values()]}
          open={choose}
          create={() => create()}
          pending={pending.current}
          remove={remove}
          save={update}
        />
      ) : (
        <>
          {side && (
            <aside>
              <div className="mk-brand">
                <Layers2 />
                Inkframe
                <button title="Hide sidebar" onClick={() => toggle(false)}>
                  <PanelLeft />
                </button>
              </div>
              <button className="if-back" onClick={() => choose('')}>
                <ArrowLeft />
                All documents
              </button>
              <div className="mk-label">
                Documents
                <button title="New document" onClick={() => create()}>
                  <Plus />
                </button>
              </div>
              {keys.map((key) => (
                <button
                  className="mk-doc"
                  key={key}
                  aria-current={current.id === key}
                  onClick={() => choose(key)}
                >
                  <FileText />
                  <span>{title(docs.get(key)!)}</span>
                </button>
              ))}
              {shots.length > 0 && (
                <>
                  <div className="mk-label">
                    Screenshots <span>{shots.length}</span>
                  </div>
                  <div className="mk-shots">
                    {shots.map((m, i) => (
                      <button
                        key={i}
                        title={m[1]}
                        onClick={() =>
                          document
                            .querySelectorAll('.mk-image')
                            [i]?.scrollIntoView({ behavior: 'smooth', block: 'center' })
                        }
                      >
                        <Picture src={m[2]!} edit={view.edits[m[2]!]} />
                        <span>{i + 1}</span>
                      </button>
                    ))}
                  </div>
                </>
              )}
              <div className="mk-grow" />
              <small>{label}</small>
            </aside>
          )}
          <main>
            <header>
              {!side && (
                <button title="All documents" onClick={() => choose('')}>
                  <ArrowLeft />
                </button>
              )}
              {!side && (
                <button title="Show sidebar" onClick={() => toggle(true)}>
                  <PanelLeft />
                </button>
              )}
              <strong>{title(view)}</strong>
              <span className="mk-grow" />
              <small role="status">
                <CloudCheck />
                {pending.current.has(current.id) ? 'Unsaved' : 'Saved'}
              </small>
              <button onClick={history} aria-pressed={!!versions}>
                <History />
                History
              </button>
            </header>
            {error && (
              <div className="mk-warning">
                {error}
                <button
                  onClick={() => {
                    warn('');
                    if (current) void flush(current.id);
                  }}
                >
                  Retry
                </button>
                <button onClick={() => create(true)}>Save a copy</button>
              </div>
            )}
            {preview && (
              <div className="mk-warning">
                Viewing version {preview.version}
                <button onClick={() => inspect(undefined)}>Back to latest</button>
                <button
                  onClick={() => {
                    update({ ...current, markdown: preview.markdown, edits: preview.edits });
                    inspect(undefined);
                    setVersions(undefined);
                    bump(generation + 1);
                  }}
                >
                  Restore version
                </button>
              </div>
            )}
            <EditorPane
              saveImage={store.image}
              key={current.id + ':' + generation + ':' + preview?.version}
              doc={view}
              readOnly={!!preview}
              open={(src) => {
                if (!preview) setImage(src);
              }}
              change={(markdown) => update({ ...docs.get(current.id)!, markdown })}
              exportPdf={(snapshot) => exports.add(snapshot, title(view))}
            />
            {versions && (
              <section className="mk-history">
                <strong>Version history</strong>
                <button onClick={history}>
                  <X />
                </button>
                {versions.map((v) => (
                  <button
                    key={v.version}
                    aria-pressed={preview?.version === v.version}
                    onClick={() => inspect(v)}
                  >
                    v{v.version} · {new Date(v.created).toLocaleString()}
                  </button>
                ))}
              </section>
            )}
          </main>
          {image && (
            <Studio
              src={image}
              initial={current.edits[image] ?? original}
              close={() => setImage('')}
              save={(edit) => {
                update({ ...current, edits: { ...current.edits, [image]: edit } });
                setImage('');
              }}
            />
          )}
        </>
      )}
      {!current && error && (
        <button
          className="mk-warning"
          onClick={() => {
            warn('');
            pending.current.forEach((key) => void flush(key));
          }}
        >
          {error} · Retry
        </button>
      )}
      {exports.jobs.length > 0 && (
        <section className="mk-downloads" aria-live="polite">
          {exports.jobs.map((job) => (
            <div key={job.id}>
              {job.url ? (
                <a href={job.url} download={job.name + '.pdf'}>
                  <Download />
                  Download PDF
                </a>
              ) : (
                job.error || (
                  <>
                    <LoaderCircle />
                    Preparing PDF…
                  </>
                )
              )}
              <small>{job.name}</small>
              {(job.url || job.error) && (
                <button title="Dismiss" onClick={() => exports.dismiss(job)}>
                  <X />
                </button>
              )}
            </div>
          ))}
        </section>
      )}
    </div>
  );
}
