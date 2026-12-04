const { test, expect } = require('../support/fixtures');

test('homepage loads correctly with the analyzer ready', async ({ cleanPage }) => {
  const { page, mockApi } = cleanPage;

  await page.goto('/');

  await expect(page).toHaveTitle(/FIXLY AI/);
  await expect(page.getByRole('heading', { level: 1, name: /FIXLY AI/ })).toBeVisible();
  await expect(page.getByText('Show it. Understand it.', { exact: false }).first()).toBeVisible();
  await expect(page.locator('#analyzer')).toBeVisible();
  await expect(page.locator('#analyzeForm')).toBeVisible();
  await expect(page.locator('#dropzone')).toBeVisible();
  await expect(page.locator('#question')).toBeVisible();
  await expect(page.getByRole('button', { name: /Analyze with FIXLY AI/ })).toBeDisabled();
  await expect(page.locator('#configBanner')).toBeHidden();

  expect(mockApi.config).toBe(1);
  await expect(page.locator('#languageSelect')).toHaveValue('auto');
  await expect(page.locator('#agentSelect')).toHaveValue('general');
});
