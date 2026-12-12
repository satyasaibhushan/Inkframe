import { z } from 'zod';

const coordinate = z.number().min(0).max(32768);
const box = z.object({
  x: coordinate,
  y: coordinate,
  w: coordinate.positive(),
  h: coordinate.positive(),
});
const mark = box.extend({
  kind: z.enum(['Rectangle', 'Ellipse', 'Text', 'Blur']),
  color: z.string().regex(/^#[a-f0-9]{6}$/i),
  text: z.string().max(300),
});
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
