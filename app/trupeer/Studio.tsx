import { useEffect, useRef, useState } from 'react';
import {
  Undo2,
  Redo2,
  Trash2,
  MousePointer2,
  RectangleHorizontal,
  Circle,
  ArrowUpRight,
  Type,
  Blend,
  Crop,
  Minus,
  Plus,
} from 'lucide-react';
import type { Edit, Box, Mark } from '../../shared/markup';
import { bitmap, paint, full } from './render';

const tools = {
  Select: MousePointer2,
  Rectangle: RectangleHorizontal,
  Ellipse: Circle,
  Arrow: ArrowUpRight,
  Text: Type,
  Blur: Blend,
  Crop,
};
type Tool = keyof typeof tools;
type Drag = {
  start: { x: number; y: number };
  before: Edit;
  mode: 'draw' | 'resize' | 'move' | 'tail';
  index: number;
};
const clamp = (v: number, max: number) => Math.max(0, Math.min(v, max));
function change(edit: Edit, index: number, box: Partial<Mark>): Edit {
  if (index === -1) return { ...edit, crop: { ...edit.crop!, ...box } };
  return { ...edit, marks: edit.marks.map((m, i) => (i === index ? { ...m, ...box } : m)) };
}
export function Studio({
  src,
  initial,
  close,
  save,
}: {
  src: string;
  initial: Edit;
  close: () => void;
  save: (value: Edit) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const drag = useRef<Drag | null>(null);
  const [image, setImage] = useState<ImageBitmap>();
  const [error, setError] = useState(false);
  const [tool, setTool] = useState<Tool>('Select');
  const [color, setColor] = useState('#ef3656');
  const [zoom, setZoom] = useState(1);
  const [steps, setSteps] = useState([initial]);
  const [cursor, setCursor] = useState(0);
  const [preview, setPreview] = useState<Edit>();
  const [index, select] = useState(-2);
  const edit = preview ?? steps[cursor]!;
  const selected = edit.marks[index];
  const box = index === -1 ? edit.crop : selected;
  const label = useRef<HTMLInputElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
    let active = true;
    const loaded = bitmap(src);
    loaded.then(
      (result) => {
        if (active) setImage(result);
      },
      () => setError(true),
    );
    return () => {
      active = false;
      void loaded.then(
        (result) => result.close(),
        () => {},
      );
    };
  }, [src]);
  useEffect(() => {
    if (image && canvas.current) paint(canvas.current, image, { ...edit, crop: null });
  }, [image, edit]);
  function commit(next: Edit) {
    setSteps([...steps.slice(0, cursor + 1), next]);
    setCursor(cursor + 1);
    setPreview(undefined);
  }
  function undo(delta: number) {
    setCursor(clamp(cursor + delta, steps.length - 1));
    select(-2);
    setTool('Select');
    setPreview(undefined);
  }
  function remove() {
    if (index === -1) commit({ ...edit, crop: null });
    else if (selected) commit({ ...edit, marks: edit.marks.filter((_, i) => i !== index) });
    select(-2);
    setTool('Select');
  }
  function point(e: React.PointerEvent) {
    const r = canvas.current!.getBoundingClientRect();
    return {
      x: clamp(Math.round(((e.clientX - r.left) * image!.width) / r.width), image!.width - 1),
      y: clamp(Math.round(((e.clientY - r.top) * image!.height) / r.height), image!.height - 1),
    };
  }
  function begin(e: React.PointerEvent<HTMLDivElement>) {
    if (e.button !== 0 || !image) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const start = point(e);
    const resize = (e.target as HTMLElement).dataset.handle;
    const tolerance = Math.max(
      (9 * image.width) / canvas.current!.getBoundingClientRect().width,
      image.width / 160,
    );
    let i = edit.marks.findLastIndex(({ kind, x, y, w, h }) => {
      if (kind !== 'Arrow') return start.x >= x && start.x <= x + w && start.y >= y && start.y <= y + h;
      const t = clamp(((start.x - x) * w + (start.y - y) * h) / (w * w + h * h), 1);
      return Math.hypot(start.x - x - t * w, start.y - y - t * h) <= tolerance;
    });
    if (tool === 'Select' && i < 0 && !resize) {
      select(-2);
      return;
    }
    if (resize) i = index;
    else if (tool === 'Crop') i = -1;
    else if (tool !== 'Select') i = edit.marks.length;
    select(i);
    const mode = resize === 'tail' ? 'tail' : resize ? 'resize' : tool === 'Select' ? 'move' : 'draw';
    drag.current = { start, before: edit, mode, index: i };
    if (mode === 'draw' && tool === 'Text') {
      const w = Math.min(Math.round(image.width * 0.28), image.width),
        h = Math.min(Math.round(image.width * 0.045), image.height);
      commit({
        ...edit,
        marks: [
          ...edit.marks,
          {
            kind: 'Text',
            text: 'Label',
            color,
            x: Math.min(start.x, image.width - w),
            y: Math.min(start.y, image.height - h),
            w,
            h,
          },
        ],
      });
      drag.current = null;
      setTool('Select');
      requestAnimationFrame(() => label.current?.select());
    }
  }
  function move(e: React.PointerEvent) {
    if (!drag.current || !image) return;
    const { start, before, mode, index: i } = drag.current;
    const p = point(e);
    const dx = p.x - start.x,
      dy = p.y - start.y;
    if (mode === 'draw') {
      const b =
        tool === 'Arrow'
          ? { ...start, w: dx, h: dy }
          : {
              x: Math.min(start.x, p.x),
              y: Math.min(start.y, p.y),
              w: Math.max(1, Math.abs(dx)),
              h: Math.max(1, Math.abs(dy)),
            };
      setPreview(
        tool === 'Crop'
          ? { ...before, crop: b }
          : {
              ...before,
              marks: [...before.marks, { ...b, color, text: '', kind: tool as Mark['kind'] }],
            },
      );
    } else {
      const b = i === -1 ? before.crop : before.marks[i];
      if (!b) return;
      if (i >= 0 && before.marks[i]?.kind === 'Arrow') {
        const { x, y, w, h } = b;
        const shift = (at: number, delta: number, distance: number, size: number) =>
          clamp(at + Math.min(distance, 0) + delta, size - 1 - Math.abs(distance)) -
          Math.min(distance, 0);
        const next =
          mode === 'move'
            ? { x: shift(x, dx, w, image.width), y: shift(y, dy, h, image.height) }
            : mode === 'tail'
              ? { ...p, w: x + w - p.x, h: y + h - p.y }
              : { w: p.x - x, h: p.y - y };
        setPreview(change(before, i, next));
        return;
      }
      setPreview(
        change(
          before,
          i,
          mode === 'move'
            ? { x: clamp(b.x + dx, image.width - b.w), y: clamp(b.y + dy, image.height - b.h) }
            : {
                w: Math.max(1, clamp(b.w + dx, image.width - b.x)),
                h: Math.max(1, clamp(b.h + dy, image.height - b.y)),
              },
        ),
      );
    }
  }
  function end() {
    if (!drag.current) return;
    drag.current = null;
    if (
      preview &&
      box &&
      (selected?.kind === 'Arrow' ? Math.hypot(box.w, box.h) > 3 : box.w > 3 && box.h > 3)
    )
      commit(preview);
    else setPreview(undefined);
    setTool('Select');
  }
  function style(b: Box) {
    const { w, h } = full(image!);
    return {
      left: (b.x / w) * 100 + '%',
      top: (b.y / h) * 100 + '%',
      width: (b.w / w) * 100 + '%',
      height: (b.h / h) * 100 + '%',
    };
  }
  return (
    <dialog
      ref={dialog}
      className="mk-studio"
      aria-label="Edit screenshot"
      onCancel={close}
      onKeyDown={(e) => {
        if (e.target instanceof HTMLInputElement) return;
        if (e.key === 'Delete' || e.key === 'Backspace') remove();
        if ((e.ctrlKey || e.metaKey) && e.key === 'z') {
          e.preventDefault();
          undo(e.shiftKey ? 1 : -1);
        }
      }}
    >
      <header>
        <strong>Edit screenshot</strong>
        <span className="mk-grow" />
        <button onClick={close}>Cancel</button>
        <button className="mk-primary" disabled={!image} onClick={() => save(edit)}>
          Apply changes
        </button>
      </header>
      <div className="mk-tools">
        {Object.entries(tools).map(([name, Icon]) => (
          <button
            key={name}
            title={name}
            aria-pressed={tool === name}
            onClick={() => {
              setTool(name as Tool);
              select(name === 'Crop' ? -1 : -2);
            }}
          >
            <Icon />
            {name}
          </button>
        ))}
        <i />
        <button title="Undo image edit" disabled={!cursor} onClick={() => undo(-1)}>
          <Undo2 />
        </button>
        <button title="Redo image edit" disabled={cursor === steps.length - 1} onClick={() => undo(1)}>
          <Redo2 />
        </button>
      </div>
      <div className="mk-stage">
        {image ? (
          <div
            className="mk-sheet"
            style={{ width: zoom * 100 + '%', maxWidth: image.width * zoom }}
            onPointerDown={begin}
            onPointerMove={move}
            onPointerUp={end}
            onPointerCancel={() => {
              drag.current = null;
              setPreview(undefined);
            }}
          >
            <canvas ref={canvas} />
            {edit.crop && <div className="mk-crop" style={style(edit.crop)} />}
            {selected?.kind === 'Arrow' ? (
              <>
                <span
                  className="mk-endpoint"
                  data-handle="tail"
                  style={style({ ...selected, w: 0, h: 0 })}
                />
                <span
                  className="mk-endpoint"
                  data-handle="resize"
                  style={style({ x: selected.x + selected.w, y: selected.y + selected.h, w: 0, h: 0 })}
                />
              </>
            ) : (
              box && (
                <div className="mk-focus" style={style(box)}>
                  <span data-handle="resize" />
                </div>
              )
            )}
          </div>
        ) : error ? (
          'Image unavailable'
        ) : (
          'Loading screenshot…'
        )}
      </div>
      <footer>
        {selected?.kind === 'Text' && (
          <input
            ref={label}
            aria-label="Label text"
            maxLength={300}
            value={selected.text}
            onChange={(e) => commit(change(edit, index, { text: e.target.value }))}
          />
        )}
        <input
          aria-label="Annotation color"
          type="color"
          value={selected?.color ?? color}
          onChange={(e) => {
            setColor(e.target.value);
            if (selected) commit(change(edit, index, { color: e.target.value }));
          }}
        />
        {selected && (
          <button onClick={remove}>
            <Trash2 />
            Delete
          </button>
        )}
        {edit.crop && (
          <button
            onClick={() => {
              commit({ ...edit, crop: null });
              select(-2);
            }}
          >
            Reset crop
          </button>
        )}
        <small>
          {tool === 'Arrow'
            ? 'Drag from the tail to the arrowhead.'
            : selected?.kind === 'Arrow'
              ? 'Drag either end to adjust the arrow.'
              : tool === 'Select'
                ? 'Drag a mark to move it or its corner to resize.'
                : tool === 'Text'
                  ? 'Click to place a label.'
                  : 'Drag across the screenshot.'}
        </small>
        <span className="mk-grow" />
        <button title="Zoom out" onClick={() => setZoom(Math.max(0.25, zoom - 0.25))}>
          <Minus />
        </button>
        {zoom * 100}%
        <button title="Zoom in" onClick={() => setZoom(Math.min(4, zoom + 0.25))}>
          <Plus />
        </button>
      </footer>
    </dialog>
  );
}
