# Inkframe

Write a guide in Markdown, mark up its screenshots and download a PDF. You can reopen a screenshot and change a crop or a label without starting over.

[Open Inkframe](https://projects.bhushan.fun/inkframe) · [Watch the walkthrough](https://github.com/satyasaibhushan/Inkframe/releases/latest/download/Inkframe.mp4) · [Download sample guides](https://github.com/satyasaibhushan/Inkframe/releases/latest/download/Inkframe-samples.zip)

## Run locally

From the repository root with Docker Compose v2 or later, run

```sh
docker compose up --build --wait
```

Open [Inkframe on port 3770](http://127.0.0.1:3770/inkframe). The database starts empty and persists in a Docker volume. Create an account with an email and password to use your documents across browsers, or choose **Continue as guest**. No external service keys are needed.

## Try it

Drop the sample ZIP into the library. Open the checkout audit, click the billing screenshot and blur the example account details. Draw a rectangle around an invoice, crop the image and apply the edits. Refresh and reset the crop. The marks stay anchored to the original.

Start an export and keep writing. The download captures the version you exported. Use **History** to compare or restore a previous revision.

## Design choices

- Tiptap edits a single document surface. Express saves Markdown and image edits together in Postgres. The browser keeps a recovery draft during autosave. A stale save fails instead of overwriting another tab.
- The screenshot studio stores coordinates in original pixels. The editor and PDF worker share a renderer, so zoom and crop do not shift annotations. The PDF embeds the flattened crop, while the workspace retains the original.
- A browser worker processes export snapshots one at a time to bound memory. Text remains selectable and each screenshot fits on one page. Keep the tab open until the download is ready. A durable queue would allow exports to finish after closing the tab.

## Limits and checks

Guest documents, images and their history stay in IndexedDB on this browser. Clearing site data deletes them. Signing in opens a separate library and never uploads guest files. An older browser workspace can still be opened from the sign-in page while its original cookie is present. History retains 30 versions per document. Imports support local Markdown images in PNG, JPEG and WebP up to 4 MB each. Blur is a visual effect. Use synthetic data when testing.

For local development, install Node 24 dependencies with `npm ci`, then run `npm run assets`, `npm run typecheck` and `npx playwright install chromium`. With the Compose app running, `npm run test:e2e` exercises imports, library actions, Markdown, image editing, pixel comparisons and twelve queued exports. Set `TEST_DATABASE_URL` to an isolated Postgres database to run the API tests with `npm test`.
