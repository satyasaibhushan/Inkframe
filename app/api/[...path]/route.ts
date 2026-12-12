import serverless from 'serverless-http';
import { z } from 'zod';
import { createApp } from '../../../server/app';

export const runtime = 'nodejs';
export const maxDuration = 120;
export const dynamic = 'force-dynamic';

const handle = serverless(createApp(), { binary: true });
const resultSchema = z.object({
  statusCode: z.number(),
  body: z.string(),
  isBase64Encoded: z.boolean(),
  headers: z.record(z.string(), z.string()),
  cookies: z.array(z.string()).default([]),
});

async function dispatch(request: Request) {
  const url = new URL(request.url);
  const headers = Object.fromEntries(request.headers);
  const body = request.body ? Buffer.from(await request.arrayBuffer()) : null;
  const result = resultSchema.parse(
    await handle(
      {
        version: '2.0',
        rawPath: url.pathname,
        rawQueryString: url.search.slice(1),
        headers,
        requestContext: { http: { method: request.method, path: url.pathname, sourceIp: '127.0.0.1' } },
        isBase64Encoded: Boolean(body),
        body: body?.toString('base64'),
      },
      {},
    ),
  );
  const responseHeaders = new Headers(result.headers);
  for (const key of ['connection', 'transfer-encoding']) responseHeaders.delete(key);
  for (const cookie of result.cookies) responseHeaders.append('Set-Cookie', cookie);
  const payload =
    request.method === 'HEAD' || [204, 304].includes(result.statusCode)
      ? null
      : result.isBase64Encoded
        ? new Uint8Array(Buffer.from(result.body, 'base64'))
        : result.body;
  return new Response(payload, { status: result.statusCode, headers: responseHeaders });
}

export { dispatch as GET, dispatch as POST, dispatch as DELETE, dispatch as HEAD };
