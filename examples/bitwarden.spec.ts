// Drives the popup of a real extension: Bitwarden, as published in the Chrome Web Store.
// Set BITWARDEN_PATH to an unpacked build to run it; .github/workflows/test.yml shows how to fetch one.
import { chromium, expect, test as base, type BrowserContext } from 'playwright/test';

import { openExtension } from '..';

const extensionPath = process.env.BITWARDEN_PATH ?? '';

const test = base.extend<{ context: BrowserContext }>({
  context: async ({}, use) => {
    const context = await chromium.launchPersistentContext('', {
      channel: 'chromium',
      args: [
        `--disable-extensions-except=${extensionPath}`,
        `--load-extension=${extensionPath}`,
        // Headless Chromium calls itself "HeadlessChrome". Bitwarden then takes it for Safari and its popup never loads.
        '--user-agent=Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36',
      ],
    });
    // Keep what the test types away from Bitwarden's servers.
    await context.route(/^https:\/\/([^/]*\.)?bitwarden\.(com|eu)\//, route => route.fulfill({ status: 400, body: '{}' }));
    // Bitwarden opens a welcome tab a few seconds after install. Close it so it cannot take the foreground mid-test.
    const welcome = context.pages()[1] ?? await context.waitForEvent('page');
    await welcome.close();
    await use(context);
    await context.close();
  },
});

test.skip(!extensionPath, 'BITWARDEN_PATH is not set');

test('clicks, types and navigates in the Bitwarden popup', async ({ page }) => {
  const popup = await openExtension(page, { path: extensionPath, timeout: 15_000 });
  // The popup opens behind the page under test, where Chromium throttles rendering and every action takes
  // a second or two. Bitwarden's login screens do not read the active tab, so bring the popup forward.
  await popup.bringToFront();
  // On a fresh install Bitwarden may interrupt with an offer to become the default password manager.
  const skip = popup.getByRole('button', { name: 'Skip' });
  await popup.addLocatorHandler(skip, () => skip.click());

  // Click through the intro carousel.
  const next = popup.getByRole('button', { name: 'Next' });
  await expect(popup.getByRole('button', { name: 'Back' })).toBeDisabled();
  while (await next.isEnabled())
    await next.click();
  // Bitwarden returns to the carousel when "Log in" is clicked before it has finished starting. Click until it sticks.
  await expect(async () => {
    await popup.getByRole('button', { name: 'Log in' }).click();
    await expect(popup).toHaveURL(/#\/login/, { timeout: 1_000 });
  }).toPass();

  // Type into the form and read the validation back.
  const email = popup.getByRole('textbox', { name: /Email address/ });
  await email.fill('not an email');
  await popup.getByRole('button', { name: 'Continue' }).click();
  await expect(popup.getByText('Input is not an email address.')).toBeVisible();
  await email.fill('nobody@example.invalid');
  await expect(email).toHaveValue('nobody@example.invalid');
  await popup.getByRole('checkbox', { name: 'Remember email' }).check();

  // Pick from a menu, then fill in and save a dialog.
  await popup.getByRole('button', { name: 'bitwarden.com' }).click();
  await popup.getByRole('menuitem', { name: 'bitwarden.eu' }).click();
  await popup.getByRole('button', { name: 'bitwarden.eu' }).click();
  await popup.getByRole('menuitem', { name: 'self-hosted' }).click();
  const dialog = popup.getByRole('dialog', { name: 'Self-hosted environment' });
  await dialog.getByRole('textbox', { name: 'Server URL' }).fill('https://bitwarden.example.invalid');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(popup.getByRole('button', { name: 'self-hosted' })).toBeVisible();

  // Submit with the keyboard and carry on to the next screen.
  await email.press('Enter');
  const password = popup.getByRole('textbox', { name: /Master password/ });
  await password.fill('correct horse battery staple');
  await expect(password).toHaveAttribute('type', 'password');
  await popup.getByRole('button', { name: 'Toggle visibility' }).click();
  await expect(password).toHaveAttribute('type', 'text');

  // The popup shares the extension's storage, so a popup opened later sees what this one saved.
  const reopened = await openExtension(page, { path: extensionPath, timeout: 15_000 });
  await expect(reopened.getByRole('button', { name: 'self-hosted' })).toBeVisible();
});
