import { test, expect, type Page } from '@playwright/test';
import { createHash } from 'node:crypto';
import { inflateSync } from 'node:zlib';
import { readFile } from 'node:fs/promises';

import { PDFDocument, PDFName, PDFRawStream } from 'pdf-lib';

async function start(page: Page) {
  page.on('pageerror', (error) => {
    throw error;
  });
  await page.goto('/inkframe');
  await page.getByRole('button', { name: 'Continue as guest' }).click();
  await expect(page.getByText('My documents')).toBeVisible();
  await page.locator('input[accept*=".zip"]').setInputFiles('public/inkframe-samples.zip');
  await expect(page.locator('.if-entry')).toHaveCount(3, { timeout: 20000 });
  await expect(page.getByTitle('Delete').first()).toBeEnabled();
  await page.locator('.if-entry').first().click();
  await expect(page.locator('.mk-image canvas').first()).toHaveJSProperty('width', 2560);
  await expect(page.getByRole('status')).toHaveText('Saved');
}
async function download(page: Page, index = 0) {
  const link = page.locator('a[download]').nth(index);
  await expect(link).toBeVisible({ timeout: 60000 });
  const done = page.waitForEvent('download');
  await link.click();
  return readFile(await (await done).path());
}
async function dimensions(bytes: Buffer) {
  const pdf = await PDFDocument.load(bytes);
  const images = pdf.context
    .enumerateIndirectObjects()
    .flatMap(([, obj]) =>
      obj instanceof PDFRawStream && obj.dict.get(PDFName.of('ColorSpace'))?.toString() === '/DeviceRGB'
        ? [[Number(obj.dict.get(PDFName.of('Width'))), Number(obj.dict.get(PDFName.of('Height')))]]
        : [],
    );
  return images;
}
test('queue twelve immutable exports while typing, then export the other two guides', async ({
  page,
}, info) => {
  await start(page);
  const button = page.getByText('Export PDF');
  for (let i = 0; i < 12; i++) await button.click();
  await page.locator('.tiptap h1').click();
  await page.keyboard.press('Home');
  await page.keyboard.type('Draft ');
  await expect(page.locator('.tiptap h1')).toContainText('Draft');
  await expect(page.locator('a[download]')).toHaveCount(12, { timeout: 85000 });
  const hashes = await page.locator('a[download]').evaluateAll(async (links) =>
    Promise.all(
      links.map(async (link) => {
        const bytes = await (await fetch((link as HTMLAnchorElement).href)).arrayBuffer();
        return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))).join(',');
      }),
    ),
  );
  expect(new Set(hashes).size).toBe(1);
  const first = await download(page);
  expect(await dimensions(first)).toHaveLength(3);
  await info.attach('guide-0', { body: first, contentType: 'application/pdf' });
  for (const [i, count, size] of [
    [1, 4, [3840, 2160]],
    [2, 3, [1920, 3740]],
  ] as const) {
    await page.locator('.mk-doc').nth(i).click();
    await expect(page.locator('.mk-image')).toHaveCount(count);
    await button.click();
    await expect(page.locator('a[download]')).toHaveCount(i + 12, { timeout: 30000 });
    const file = await download(page);
    await info.attach('guide-' + i, { body: file, contentType: 'application/pdf' });
    const images = await dimensions(file);
    expect(images).toHaveLength(count);
    expect(images).toContainEqual(size);
  }
});
test('edit, reload, adjust and restore a screenshot', async ({ page }, info) => {
  await start(page);
  const shot = page.locator('.mk-image button').first();
  await shot.click();
  const canvas = page.locator('dialog canvas');
  await expect(canvas).toHaveJSProperty('width', 2560);
  const r = (await canvas.boundingBox())!;
  async function draw(tool: string, x: number, y: number, w: number, h: number) {
    await page.getByTitle(tool, { exact: true }).click();
    await page.mouse.move(r.x + x * r.width, r.y + y * r.height);
    await page.mouse.down();
    await page.mouse.move(r.x + (x + w) * r.width, r.y + (y + h) * r.height, { steps: 4 });
    await page.mouse.up();
  }
  await draw('Rectangle', 0.2, 0.25, 0.15, 0.08);
  await draw('Ellipse', 0.4, 0.3, 0.09, 0.08);
  await draw('Arrow', 0.65, 0.4, -0.12, 0);
  await expect(page.locator('.mk-endpoint')).toHaveCount(2);
  await page
    .locator('[data-handle=resize]')
    .dragTo(canvas, { targetPosition: { x: 0.5 * r.width, y: 0.35 * r.height } });
  await draw('Arrow', 0.68, 0.2, 0, 0.18);
  await expect(page.locator('.mk-endpoint')).toHaveCount(2);
  await draw('Blur', 0.25, 0.45, 0.35, 0.06);
  await draw('Text', 0.24, 0.18, 0, 0);
  await page.getByLabel('Label text').fill('Before launch');
  await draw('Crop', 0.1, 0.1, 0.65, 0.55);
  await page.getByTitle('Undo image edit').click();
  await expect(page.getByText('Reset crop')).toHaveCount(0);
  await page.getByTitle('Redo image edit').click();
  await page.getByText('Apply changes').click();
  await expect(page.getByRole('status')).toHaveText('Saved');
  await page.reload();
  await expect
    .poll(() => shot.locator('canvas').evaluate((c) => (c as HTMLCanvasElement).width))
    .toBeGreaterThan(1000);
  const expected = await shot.locator('canvas').evaluate(async (element) => {
    const canvas = element as HTMLCanvasElement;
    const rgba = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data;
    const rgb = new Uint8Array((rgba.length * 3) / 4);
    for (let i = 0, j = 0; i < rgba.length; i++) if (i % 4 !== 3) rgb[j++] = rgba[i]!;
    const hash = await crypto.subtle.digest('SHA-256', rgb);
    return { width: canvas.width, hash: Array.from(new Uint8Array(hash)) };
  });
  expect(expected.width).toBeLessThan(2000);
  const png = await shot.locator('canvas').evaluate((c) => (c as HTMLCanvasElement).toDataURL());
  await info.attach('edited', {
    body: Buffer.from(png.split(',')[1]!, 'base64'),
    contentType: 'image/png',
  });
  await page.getByText('Export PDF').click();
  const file = await download(page);
  const pdf = await PDFDocument.load(file);
  const screenshot = pdf.context
    .enumerateIndirectObjects()
    .find(
      ([, obj]) =>
        obj instanceof PDFRawStream &&
        obj.dict.get(PDFName.of('ColorSpace'))?.toString() === '/DeviceRGB' &&
        Number(obj.dict.get(PDFName.of('Width'))) === expected.width,
    )?.[1];
  if (!(screenshot instanceof PDFRawStream)) throw Error('Missing edited screenshot');
  expect(Array.from(createHash('sha256').update(inflateSync(screenshot.contents)).digest())).toEqual(
    expected.hash,
  );
  await info.attach('edited-export', { body: file, contentType: 'application/pdf' });
  await shot.click();
  await page.getByText('Reset crop').click();
  await canvas.click({ position: { x: 0.68 * r.width, y: 0.3 * r.height } });
  await expect(page.locator('.mk-endpoint')).toHaveCount(2);
  await canvas.click({ position: { x: 0.26 * r.width, y: 0.2 * r.height } });
  await expect(page.getByLabel('Label text')).toHaveValue('Before launch');
  await page.getByText('Delete', { exact: true }).click();
  await page.getByText('Apply changes').click();
  await expect(page.getByRole('status')).toHaveText('Saved');
  await page.getByText('History', { exact: true }).click();
  await page.locator('.mk-history button').nth(2).click();
  await page.getByText('Restore version').click();
  await expect
    .poll(() =>
      shot
        .locator('canvas')
        .evaluate((c) => (c as HTMLCanvasElement).toDataURL())
        .then((s) => s === png),
    )
    .toBe(true);
});
test('format Markdown and insert images by file, paste and drop, including immediate reload', async ({
  page,
}) => {
  await start(page);
  await page.getByTitle('New document').click();
  const editor = page.locator('.tiptap');
  await editor.click();
  await page.keyboard.type('# Guide');
  await expect(editor.locator('h1')).toHaveText('Guide');
  await page.keyboard.press('Enter');
  await page.keyboard.type('**Check** this');
  await expect(editor.locator('strong')).toHaveText('Check');
  await page
    .locator('input[type=file]')
    .setInputFiles('public/trupeer/03-checkout-visual-audit/images/payment-state-diagram.png');
  await expect(editor.locator('.mk-image')).toHaveCount(1);
  for (const type of ['paste', 'drop']) {
    await editor.evaluate(async (el, type) => {
      const transfer = new DataTransfer();
      const blob = await (
        await fetch('/trupeer/03-checkout-visual-audit/images/payment-state-diagram.png')
      ).blob();
      transfer.items.add(new File([blob], type + '.png', { type: 'image/png' }));
      const box = el.getBoundingClientRect();
      el.dispatchEvent(
        type === 'paste'
          ? new ClipboardEvent('paste', { bubbles: true, clipboardData: transfer })
          : new DragEvent('drop', {
              clientX: box.left + 80,
              clientY: box.top + 60,
              bubbles: true,
              dataTransfer: transfer,
            }),
      );
    }, type);
    await expect(editor.locator('.mk-image')).toHaveCount(type === 'paste' ? 2 : 3);
  }
  await page.reload();
  await expect(editor.locator('.mk-image')).toHaveCount(3);
  await expect(editor.locator('strong')).toHaveText('Check');
  await expect(page.getByRole('status')).toHaveText('Saved');
});
test('typed Markdown links and pipe tables survive reload', async ({ page }) => {
  await start(page);
  await page.getByTitle('New document').click();
  const editor = page.locator('.tiptap');
  await editor.click();
  for (const line of ['# A & B', '[Link](https://example.com)', '| Column | Value |', '| --- | --- |']) {
    await page.keyboard.type(line);
    await page.keyboard.press('Enter');
  }
  await page.keyboard.type('First');
  await expect(editor.locator('td').first()).toHaveText('First');
  await page.reload();
  await expect(editor.locator('td').first()).toHaveText('First');
  await expect(editor.locator('a')).toHaveAttribute('href', 'https://example.com');
  await expect(page.locator('main header strong')).toHaveText('A & B');
});

test('empty library, import errors and document lifecycle', async ({ page }) => {
  await page.goto('/trupeer');
  await expect(page).toHaveURL(/inkframe$/);
  await page.getByRole('button', { name: 'Continue as guest' }).click();
  const input = page.locator('input[accept*=".zip"]');
  const md = (body: string) => ({
    name: 'test.md',
    mimeType: 'text/markdown',
    buffer: Buffer.from(body),
  });
  await input.setInputFiles(md('# Test\n![Missing](missing.jpg)'));
  await expect(page.locator('main').getByRole('alert')).toContainText('Missing image');
  await input.setInputFiles(md('# Test\n\nLibrary test'));
  await expect(page.getByRole('status')).toHaveText('Saved');
  await page.getByText('All documents').click();
  await page.getByTitle('Duplicate').click();
  await page.getByPlaceholder('Search documents').fill('Copy of');
  await expect(page.locator('.if-entry')).toHaveCount(1);
  await page.getByTitle('Rename').click();
  await page.getByLabel('Document name').fill('Renamed');
  await page.locator('dialog button.mk-primary').click();
  await page.getByPlaceholder('Search documents').clear();
  await expect(page.getByTitle('Delete').last()).toBeEnabled();
  await page.reload();
  await expect(page.getByText('Renamed', { exact: false })).toBeVisible();
  await page.locator('.if-item').filter({ hasText: 'Renamed' }).getByTitle('Delete').click();
  await page.locator('dialog button.mk-primary').click();
  await expect(page.locator('.if-entry')).toHaveCount(1);
  await page.reload();
  await expect(page.locator('.if-entry')).toHaveCount(1);
});

test('folder import resolves relative images and keeps the mobile search field readable', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/inkframe');
  await page.getByRole('button', { name: 'Continue as guest' }).click();
  await page.locator('input[webkitdirectory]').setInputFiles('public/trupeer/01-sso-onboarding-guide');
  await expect(page.locator('.mk-image canvas')).toHaveCount(3);
  await page.getByTitle('All documents').click();
  const search = page.getByPlaceholder('Search documents');
  expect(await search.evaluate((input) => input.clientWidth)).toBeGreaterThan(160);
  expect(await page.evaluate(() => document.body.scrollWidth)).toBe(390);
});

test('guest documents and images stay local across exit and reload', async ({ page }) => {
  const requests: string[] = [];
  page.on('request', (request) => {
    if (request.url().includes('/api/trupeer') && !request.url().endsWith('/auth/session'))
      requests.push(request.url());
  });
  await page.goto('/inkframe');
  await page.getByText('Continue as guest').click();
  await page.locator('input[webkitdirectory]').setInputFiles('public/trupeer/03-checkout-visual-audit');
  await expect(page.locator('.mk-image canvas')).toHaveCount(3);
  await expect(page.getByRole('status')).toHaveText('Saved');
  await page.getByText('All documents').click();
  await page.getByText('Exit workspace').click();
  await page.reload();
  await page.getByText('Continue as guest').click();
  await page.locator('.if-entry').click();
  await expect(page.locator('.mk-image canvas').first()).toHaveJSProperty('width', 1920);
  await page.getByText('Export PDF').click();
  expect(await dimensions(await download(page))).toHaveLength(3);
  expect(requests).toEqual([]);
});

test('password accounts keep private documents across browsers', async ({ page, browser, baseURL }) => {
  test.skip(!baseURL?.startsWith('http://127.0.0.1:'), 'Local test accounts only');
  const email = crypto.randomUUID() + '@example.test';
  const password = crypto.randomUUID();
  async function credentials(tab: Page) {
    await tab.getByLabel('Email').fill(email);
    await tab.getByLabel('Password').fill(password);
  }
  await page.goto('/inkframe');
  await page.getByText('Create an account').click();
  await credentials(page);
  await page.getByRole('button', { name: 'Create account', exact: true }).click();
  await expect(page.getByText(email)).toBeVisible();
  const owner = (await (await page.request.get('/api/trupeer/auth/session')).json()).account.id;
  const path = '/api/trupeer/account/' + owner;
  const cookies = await page.context().cookies();
  expect(cookies.some((c) => c.name === 'inkframe_session' && c.httpOnly)).toBe(true);
  expect(cookies.some((c) => c.name === 'projects_session')).toBe(false);
  await page.locator('input[webkitdirectory]').setInputFiles('public/trupeer/03-checkout-visual-audit');
  await expect(page.getByRole('status')).toHaveText('Saved');
  await page.getByText('All documents').click();
  await page.getByText('Sign out').click();
  await expect(page.getByText('Continue as guest')).toBeVisible();
  expect((await page.request.get(path)).status()).toBe(401);
  await page.getByText('Continue as guest').click();
  await expect(page.getByText('My documents')).toBeVisible();
  await expect(page.locator('.if-entry')).toHaveCount(0);
  const other = await browser.newPage({ baseURL });
  try {
    await other.goto('/inkframe');
    await credentials(other);
    await other.getByRole('button', { name: 'Sign in', exact: true }).click();
    await other.locator('.if-entry').click();
    await expect(other.locator('.mk-image canvas').first()).toHaveJSProperty('width', 1920);
    expect((await other.request.get('/api/trupeer/account/' + crypto.randomUUID())).status()).toBe(403);
  } finally {
    await other.close();
  }
});
