const { test, expect } = require('../support/fixtures');
const { TEST_IMAGE } = require('../support/mockApi');

test('Enter sends the question', async ({ cleanPage }) => {
  const { page, mockApi } = cleanPage;

  await page.goto('/');
  await page.locator('#question').fill('Enter should submit this question.');
  await page.locator('#question').press('Enter');

  await expect(page.locator('#resultStage')).toBeVisible();
  expect(mockApi.analyze).toHaveLength(1);
  expect(mockApi.analyze[0].question).toBe('Enter should submit this question.');
});

test('Shift+Enter creates a new line instead of sending', async ({ cleanPage }) => {
  const { page, mockApi } = cleanPage;

  await page.goto('/');
  await page.locator('#question').fill('First line');
  await page.locator('#question').press('Shift+Enter');
  await page.locator('#question').type('Second line');

  await expect(page.locator('#question')).toHaveValue('First line\nSecond line');
  await expect(page.locator('#resultStage')).toBeHidden();
  expect(mockApi.analyze).toHaveLength(0);
});

test('Enter in a follow-up chat sends the message', async ({ cleanPage }) => {
  const { page, mockApi } = cleanPage;

  await page.goto('/');
  await page.locator('#fileInput').setInputFiles(TEST_IMAGE);
  await page.getByRole('button', { name: /Analyze with FIXLY AI/ }).click();
  await expect(page.locator('#resultStage')).toBeVisible();

  await page.locator('#chatInput').fill('What should I check first?');
  await page.locator('#chatInput').press('Enter');

  await expect(page.locator('#chatLog')).toContainText('What should I check first?');
  await expect(page.locator('#chatLog')).toContainText('Here is a mocked follow-up answer.');
  expect(mockApi.chat).toHaveLength(1);
});
