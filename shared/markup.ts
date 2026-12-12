import { z } from 'zod';

const coordinate = z.number().min(0).max(32768);
const box = z.object({
  x: coordinate,
  y: coordinate,
  w: coordinate.positive(),
  h: coordinate.positive(),
});
const mark = box
  .extend({
    kind: z.enum(['Rectangle', 'Ellipse', 'Text', 'Blur', 'Arrow']),
    w: z.number().min(-32768).max(32768),
    h: z.number().min(-32768).max(32768),
    color: z.string().regex(/^#[a-f0-9]{6}$/i),
    text: z.string().max(300),
  })
  .refine(({ kind, x, y, w, h }) =>
    kind === 'Arrow'
      ? Math.hypot(w, h) > 3 && x + w >= 0 && x + w <= 32768 && y + h >= 0 && y + h <= 32768
      : w > 0 && h > 0,
  );
const edit = z.object({ crop: box.nullable(), marks: z.array(mark).max(200) });
export const revision = z.object({
  id: z.union([z.uuid(), z.enum(['sso', 'webhooks', 'checkout'])]),
  version: z.int().nonnegative(),
  markdown: z.string().max(500000),
  edits: z.record(z.string().max(512), edit),
});
export type Box = z.infer<typeof box>;
export type Mark = z.infer<typeof mark>;
export type Edit = z.infer<typeof edit>;
export type Revision = z.infer<typeof revision>;
