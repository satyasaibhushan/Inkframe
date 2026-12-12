import { guestImage, guestPrefix } from './guest';
import type { Edit, Box } from '../../shared/markup';

export const original: Edit = { crop: null, marks: [] };
export function full(image: { width: number; height: number }): Box {
  return { x: 0, y: 0, w: image.width, h: image.height };
}
export function localImage(src: string) {
  return /^\/(trupeer\/[^/]+\/images\/|inkframe-local\/|api\/trupeer\/(?:account\/[a-f0-9-]{36}\/)?images\/)[\w.-]+$/.test(
    src,
  );
}
export async function bitmap(src: string) {
  if (!localImage(src)) throw Error('Upload the image before exporting.');
  if (src.startsWith(guestPrefix)) return createImageBitmap(await guestImage(src));
  const res = await fetch(src);
  if (!res.ok) throw Error('Could not load an image.');
  return createImageBitmap(await res.blob());
}

// Coordinates always refer to the untouched source, including while a crop is active.
export function paint(canvas: HTMLCanvasElement | OffscreenCanvas, image: ImageBitmap, edit: Edit) {
  const crop = edit.crop ?? full(image);
  canvas.width = crop.w;
  canvas.height = crop.h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true }) as
    CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
  ctx.translate(-crop.x, -crop.y);
  ctx.drawImage(image, 0, 0);
  const unit = Math.max(2, image.width / 340);
  for (const { kind, x, y, w, h, text, color } of edit.marks) {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = unit;
    if (kind === 'Arrow') {
      // Signed offsets keep the tip at the end of the drag, even for leftward arrows.
      const length = Math.hypot(w, h);
      const head = Math.min(unit * 6, length * 0.45);
      ctx.translate(x, y);
      ctx.rotate(Math.atan2(h, w));
      ctx.lineCap = 'round';
      ctx.lineWidth = Math.min(unit * 1.4, head / 2);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(length - head * 0.65, 0);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(length, 0);
      ctx.lineTo(length - head, -head * 0.5);
      ctx.lineTo(length - head * 0.78, 0);
      ctx.lineTo(length - head, head * 0.5);
      ctx.closePath();
      ctx.fill();
    }
    if (kind === 'Rectangle') ctx.strokeRect(x, y, w, h);
    if (kind === 'Ellipse') {
      ctx.beginPath();
      ctx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, 2 * Math.PI);
      ctx.stroke();
    }
    if (kind === 'Text') {
      ctx.font = 'bold ' + Math.round(h * 0.8) + 'px Arial';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, x, y + h / 2, w);
    }
    if (kind === 'Blur') {
      const radius = Math.max(8, Math.ceil(image.width / 110));
      const buffer = new OffscreenCanvas(Math.ceil(w / radius), Math.ceil(h / radius));
      buffer.getContext('2d')!.drawImage(image, x, y, w, h, 0, 0, buffer.width, buffer.height);
      ctx.fillStyle = '#fff';
      ctx.fillRect(x, y, w, h);
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(buffer, x, y, w, h);
    }
    ctx.restore();
  }
}
