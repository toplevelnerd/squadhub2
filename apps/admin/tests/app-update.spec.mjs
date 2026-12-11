import { expect, test } from '@playwright/test';

test.use({ locale: 'de-DE' });

test('offers a PWA update in the global header and reloads only on request', async ({ page }) => {
  const oldSha = 'a'.repeat(40);
  const newSha = 'b'.repeat(40);
  let deployedSha = oldSha;
  let opens = 0;

  await page.route('/', async (route) => {
    opens++;
    const response = await route.fetch();
    await route.fulfill({
      response,
      body: (await response.text()).replace('__SQUADHUB_RELEASE_SHA__', deployedSha),
    });
  });
  await page.route('**/deployment.json', (route) => route.fulfill({ json: { sha: deployedSha } }));

  const update = page.getByRole('button', { name: 'App aktualisieren' });
  const version = page.locator('meta[name="squadhub-release"]');

  const initialCheck = page.waitForResponse('**/deployment.json');
  await page.goto('/');
  await initialCheck;
  await expect(version).toHaveAttribute('content', oldSha);
  await expect(update).toBeHidden();

  deployedSha = newSha;
  await expect.poll(async () => {
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    return update.isVisible();
  }).toBe(true);
  await expect(page.locator('#workspace-header').getByRole('button', { name: 'App aktualisieren' })).toBeVisible();
  await expect(version).toHaveAttribute('content', oldSha);
  expect(opens).toBe(1);

  const reloadedCheck = page.waitForResponse('**/deployment.json');
  await update.click();
  await reloadedCheck;
  await expect(version).toHaveAttribute('content', newSha);
  await expect(update).toBeHidden();
  expect(opens).toBe(2);
});
