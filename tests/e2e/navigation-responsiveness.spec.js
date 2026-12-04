const { test, expect } = require('../support/fixtures');

async function openNavIfNeeded(page) {
  const navToggle = page.locator('#navToggle');
  if (!(await navToggle.isVisible())) return false;

  await expect(navToggle).toHaveAttribute('aria-expanded', 'false');
  await navToggle.click();
  await expect(page.locator('#siteNav')).toHaveClass(/is-open/);
  await expect(navToggle).toHaveAttribute('aria-expanded', 'true');
  return true;
}

test('navigation links and important buttons work', async ({ cleanPage }) => {
  const { page } = cleanPage;

  await page.goto('/');

  await page.getByRole('link', { name: /Upload & Analyze/ }).click();
  await expect(page).toHaveURL(/#analyzer$/);

  const opened = await openNavIfNeeded(page);
  const nav = page.locator('#siteNav');
  await nav.getByRole('link', { name: 'Examples', exact: true }).click();
  await expect(page).toHaveURL(/#examples$/);
  if (opened) {
    await expect(nav).not.toHaveClass(/is-open/);
    await expect(page.locator('#navToggle')).toHaveAttribute('aria-expanded', 'false');
  }

  const windowsExample = page.locator('.example-card', {
    has: page.getByRole('heading', { name: 'Windows error' }),
  });
  await windowsExample.getByRole('button', { name: /Start with this/ }).click();
  await expect(page.locator('#question')).toHaveValue(/Windows error/);

  await page.locator('.faq-item').first().locator('summary').click();
  await expect(page.locator('.faq-item').first().locator('p')).toBeVisible();
});

test('suggestion chips fill the question field', async ({ cleanPage }) => {
  const { page } = cleanPage;

  await page.goto('/');
  await page.getByRole('button', { name: 'Explain simply' }).click();

  await expect(page.locator('#question')).toHaveValue('What does this mean? Explain it simply.');
  await expect(page.locator('#charCount')).toHaveText(/^\d+ \/ 2000$/);
});

test('desktop and mobile layouts render without horizontal overflow', async ({ cleanPage }) => {
  const { page } = cleanPage;

  await page.goto('/');

  const viewport = page.viewportSize();
  const isMobile = Boolean(viewport && viewport.width <= 860);

  if (isMobile) {
    await expect(page.locator('#navToggle')).toBeVisible();
    await expect(page.locator('#siteNav')).toBeHidden();
  } else {
    await expect(page.locator('#navToggle')).toBeHidden();
    await expect(page.locator('#siteNav')).toBeVisible();
  }

  await expect(page.locator('#analyzerShell')).toBeVisible();
  await expect(page.locator('#languageSelect')).toBeVisible();
  await expect(page.locator('#agentSelect')).toBeVisible();

  const overflow = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  expect(overflow.scrollWidth - overflow.clientWidth).toBeLessThanOrEqual(2);
});
