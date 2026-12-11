import { expect, test } from '@playwright/test';

test.use({ locale: 'de-DE', viewport: { width: 390, height: 844 } });

test('keeps the PWA update at the bottom while scrolling and reloads only on request', async ({ page }) => {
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
  const updatePosition = await update.boundingBox();
  expect(updatePosition.y + updatePosition.height).toBeGreaterThan(800);

  await page.locator('main.workspace').evaluate((workspace) => { workspace.style.minHeight = '200vh'; });
  const scrollTop = await page.locator('ion-content.workspace-content').evaluate(async (content) => {
    const scroll = await content.getScrollElement();
    scroll.scrollTop = 600;
    return scroll.scrollTop;
  });
  expect(scrollTop).toBeGreaterThan(0);
  expect(await update.boundingBox()).toEqual(updatePosition);
  await expect(update).toBeInViewport({ ratio: 1 });
  await expect(version).toHaveAttribute('content', oldSha);
  expect(opens).toBe(1);

  const reloadedCheck = page.waitForResponse('**/deployment.json');
  await update.click();
  await reloadedCheck;
  await expect(version).toHaveAttribute('content', newSha);
  await expect(update).toBeHidden();
  expect(opens).toBe(2);
});
