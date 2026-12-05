# jm-playwright-chrome-ui

Helpers for driving Chrome extension UI from Playwright.

This package is Chromium-only. It uses the experimental Chrome DevTools
Protocol Extensions domain and is tested with Playwright's bundled Chromium.

Use these helpers only in tests with trusted extensions, trusted pages, and
throwaway browser profiles. Do not run them against your day-to-day Chrome
profile or any browser exposed to untrusted remote debugging clients.

## Install

```bash
npm install playwright@1.65 jm-playwright-chrome-ui
npx playwright install chromium
```

## Example

```ts
import * as path from 'node:path';

import { chromium } from 'playwright';
import { openExtension } from 'jm-playwright-chrome-ui';

const extensionPath = path.resolve('my-extension/dist');
const context = await chromium.launchPersistentContext('', {
  channel: 'chromium',
  args: [
    `--disable-extensions-except=${extensionPath}`,
    `--load-extension=${extensionPath}`,
  ],
});

try {
  const page = await context.newPage();
  await page.setContent('<title>Extension target</title>');

  const extensionPage = await openExtension(page, { path: extensionPath });
  await extensionPage.getByRole('button', { name: 'Run' }).click();
} finally {
  await context.close();
}
```

## APi

- `listExtensions(target)` lists loaded Chrome extensions.
- `triggerExtensionAction(page, selector)` triggers an extension toolbar action.
- `openExtension(page, options)` waits for the selected extension, opens its action, and returns an automatable Playwright `Page`.

Selectors can use `id`, `name`, `path`, or a combination of those fields. Passing
both `name` and `path` is recommended when more than one extension may be loaded.

Playwright 1.65 does not expose the native toolbar popup as a `Page`.
`openExtension` therefore returns a fresh, tab-hosted copy of the detected popup
URL. It brings the original page back to the foreground before loading that copy,
so popup code that queries the active tab still sees the page under test. Popup
startup code runs in both the native popup and the tab-hosted copy; keep
irreversible startup effects out of popup initialization.

Extension pages that open in tabs, such as install-time welcome pages, are not
mistaken for the popup, and a popup that such a tab dismisses while it loads is
opened again. A side panel that the action opens is returned the same way.
`openExtension` fails when the action has no popup or is disabled for the page,
as Redux DevTools is on pages without a store.

Chrome drops action clicks sent before a just-loaded extension's service worker
has registered its listeners. Give the worker a moment after launch before
triggering an action that relies on `chrome.action.onClicked` or on a side panel
opened by the click.

## Real Extension Example

[`examples/bitwarden.spec.ts`](examples/bitwarden.spec.ts) drives the popup of
Bitwarden's published build the way a client test would: clicks, typing,
checkboxes, a menu, a dialog, keyboard submission, and a second popup that sees
what the first one saved. CI runs it against a fresh download.

```bash
BITWARDEN_PATH=/path/to/unpacked/bitwarden npm run test:example
```

Three things it shows that apply to other extensions too:

- The returned page sits behind the page under test, which is what lets the
  popup see that page as the active tab. Chromium throttles rendering there, so
  each Playwright action takes about a second. Call `popup.bringToFront()` once
  the popup no longer needs the active tab.
- Headless Chromium reports `HeadlessChrome` in its user agent. Extensions that
  look for `Chrome/` there, as Bitwarden does, misbehave until the browser is
  launched with an ordinary `--user-agent`.
- The returned page is a tab, so popup code that calls `window.close()` closes it.

This release is tested with Playwright 1.65.x and requires Node.js 22 or newer.
CI covers Node.js 22 and 24.

## Release Checks

```bash
npm run build
npm run typecheck
npm run test:unit
npm run test:e2e
npm pack --dry-run
npm publish --dry-run
```
