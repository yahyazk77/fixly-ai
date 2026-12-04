const { test, expect } = require('@playwright/test');

// Optional, live integration check. Excluded from the default mocked run.
// Enable with REAL_AI_TESTS=1 (PowerShell: $env:REAL_AI_TESTS='1').
test('live AI text analysis and follow-up', async ({ page, request }) => {
  const configResponse = await request.get('/api/config');
  const configBody = await configResponse.json();

  test.skip(
    !configBody || !configBody.config || configBody.config.configured !== true,
    'Real AI is not configured on the server. Add AI_API_KEY to backend/.env to enable this optional test.',
  );

  test.slow();

  await page.goto('/');

  await page.locator('#question').fill('In one sentence, why does a phone get warm while charging?');
  await page.getByRole('button', { name: /Analyze with FIXLY AI/ }).click();

  await expect(page.locator('#resultStage')).toBeVisible({ timeout: 120_000 });
  await expect(page.locator('#resultGrid')).not.toBeEmpty();

  await page.locator('#chatInput').fill('Give me one safety tip.');
  await page.locator('#chatInput').press('Enter');

  await expect(page.locator('#chatLog .chat-msg')).toHaveCount(2, { timeout: 120_000 });
  await expect(page.locator('#chatLog .chat-msg--assistant').last()).not.toBeEmpty();
});
