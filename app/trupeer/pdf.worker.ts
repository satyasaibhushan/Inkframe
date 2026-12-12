/// <reference lib="webworker" />
import pdf from 'pdfmake/build/pdfmake';
import fonts from 'pdfmake/build/vfs_fonts';
import type { Content, ContentText, TDocumentDefinitions } from 'pdfmake/interfaces';
import type { JSONContent } from '@tiptap/core';
import type { Revision } from '../../shared/markup';
import { bitmap, original, paint } from './render';

export type Snapshot = { doc: JSONContent; edits: Revision['edits'] };
function runs(text: string): ContentText[] {
  return text
    .split(/([←→↔≥≤]|[^\s←→↔≥≤]{18,})/u)
    .filter(Boolean)
    .map((part) => {
      if (part.length >= 18 && !/\s/.test(part)) return { text: part, wordBreak: 'break-all' };
      return /^[←→↔≥≤]$/.test(part) ? { text: part, font: 'Mono' } : { text: part };
    });
}
function inline(n: JSONContent): ContentText {
  const out: ContentText = {
    text: n.text ? runs(n.text) : n.type === 'hardBreak' ? '\n' : (n.content ?? []).map(inline),
  };
  for (const m of n.marks ?? []) {
    if (m.type === 'bold') out.bold = true;
    if (m.type === 'italic') out.italics = true;
    if (m.type === 'strike') out.decoration = 'lineThrough';
    if (m.type === 'code') {
      out.background = '#edf0f7';
      out.font = 'Mono';
    }
    if (m.type === 'link') {
      out.link = m.attrs?.href;
      out.color = '#5341be';
      out.decoration = 'underline';
    }
  }
  return out;
}
async function build({ doc, edits }: Snapshot) {
  const response = await fetch('/markup-font/mono.ttf');
  if (!response.ok) throw Error('Unable to load the PDF font');
  const mono = new FileReaderSync().readAsDataURL(await response.blob()).split(',')[1]!;
  const images: Record<string, string> = {};
  async function blocks(n: JSONContent): Promise<Content[]> {
    const list: Content[] = [];
    for (const child of n.content ?? []) list.push(await block(child));
    return list;
  }
  async function block(n: JSONContent): Promise<Content> {
    switch (n.type) {
      case 'image': {
        const src: string = n.attrs?.src;
        if (!images[src]) {
          const image = await bitmap(src);
          const surface = new OffscreenCanvas(1, 1);
          paint(surface, image, edits[src] ?? original);
          image.close();
          const blob = await surface.convertToBlob();
          images[src] = new FileReaderSync().readAsDataURL(blob);
          surface.width = 1;
        }
        return { image: src, fit: [487, 704], alignment: 'center', margin: [0, 8, 0, 12] };
      }
      case 'heading': {
        const level: number = n.attrs?.level;
        return {
          ...inline(n),
          fontSize: [23, 17, 14][level - 1] ?? 12,
          headlineLevel: level,
          bold: true,
          margin: [0, 12, 0, 7],
        };
      }
      case 'blockquote':
        return { stack: await blocks(n), margin: [14, 5, 10, 6], color: '#52419c' };
      case 'orderedList':
        return { ol: await blocks(n), start: n.attrs?.start, margin: [10, 2, 0, 6] };
      case 'bulletList':
        return { ul: await blocks(n), margin: [10, 2, 0, 6] };
      case 'taskItem':
        return {
          columns: [{ text: n.attrs?.checked ? '[x]' : '[ ]', width: 18 }, { stack: await blocks(n) }],
        };
      case 'codeBlock':
        return {
          ...inline(n),
          font: 'Mono',
          fontSize: 8.5,
          preserveLeadingSpaces: true,
          background: '#f2f3f8',
          margin: [6, 5, 6, 10],
        };
      case 'horizontalRule':
        return {
          canvas: [{ type: 'line', x1: 0, y1: 0, x2: 485, y2: 0, lineWidth: 0.6, lineColor: '#dadbe5' }],
          margin: [0, 6, 0, 6],
        };
      case 'table': {
        const rows = n.content ?? [];
        const body = rows.map((row) =>
          (row.content ?? []).map((cell) => ({
            ...inline(cell),
            bold: cell.type === 'tableHeader',
            fillColor: cell.type === 'tableHeader' ? '#eeeafd' : undefined,
            margin: [2, 4, 2, 4] as [number, number, number, number],
          })),
        );
        return {
          table: { body, widths: body[0]!.map(() => '*'), headerRows: 1, dontBreakRows: true },
          fontSize: 8.5,
          layout: 'lightHorizontalLines',
          margin: [0, 6, 0, 10],
        };
      }
      case 'paragraph':
        return { ...inline(n), margin: [0, 0, 0, 6] };
      default:
        return { stack: await blocks(n) };
    }
  }
  const definition: TDocumentDefinitions = {
    pageSize: 'A4',
    pageMargins: [54, 48, 54, 52],
    images,
    content: await blocks(doc),
    defaultStyle: { fontSize: 10.5, lineHeight: 1.25, color: '#202332' },
    info: { creationDate: new Date(0), modDate: new Date(0) },
    footer: (page) => ({
      text: String(page),
      alignment: 'right',
      margin: [0, 12, 54, 0],
      fontSize: 9,
      color: '#676877',
    }),
    pageBreakBefore: (node, following, next) =>
      Boolean(
        node.headlineLevel &&
        next.length &&
        !following.some((n) => !n.headlineLevel && (n.text || n.image || n.table)),
      ),
  };
  return new Promise<Blob>((resolve) =>
    pdf
      .createPdf(
        definition,
        undefined,
        {
          Roboto: {
            normal: 'Roboto-Regular.ttf',
            bold: 'Roboto-Medium.ttf',
            italics: 'Roboto-Italic.ttf',
            bolditalics: 'Roboto-MediumItalic.ttf',
          },
          Mono: { normal: 'mono.ttf', bold: 'mono.ttf', italics: 'mono.ttf', bolditalics: 'mono.ttf' },
        },
        { ...fonts, 'mono.ttf': mono },
      )
      .getBlob(resolve),
  );
}
self.onmessage = async ({ data }: MessageEvent<Snapshot>) => {
  try {
    self.postMessage(await build(data));
  } catch (error) {
    self.postMessage(String(error));
  }
};
