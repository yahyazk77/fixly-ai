const { test, expect } = require('../support/fixtures');
const { TEST_IMAGE } = require('../support/mockApi');

async function analyzeImageForChat(page) {
  await page.goto('/');
  await page.locator('#fileInput').setInputFiles(TEST_IMAGE);
  await page.getByRole('button', { name: /Analyze with FIXLY AI/ }).click();
  await expect(page.locator('#resultStage')).toBeVisible();
}

test('follow-up conversation sends bounded history and keeps original image context', async ({ cleanPage }) => {
  const { page, mockApi } = cleanPage;

  await analyzeImageForChat(page);

  await page.locator('#chatInput').fill('What should I check next?');
  await page.locator('#chatInput').press('Enter');

  await expect(page.locator('#chatLog .chat-msg')).toHaveCount(2);
  await expect(page.locator('#chatLog')).toContainText('What should I check next?');
  await expect(page.locator('#chatLog')).toContainText('Here is a mocked follow-up answer.');

  expect(mockApi.chat).toHaveLength(1);
  const chatCall = mockApi.chat[0];
  expect(chatCall.hasMessage).toBe(true);
  expect(chatCall.message).toBe('What should I check next?');
  expect(chatCall.hasImage).toBe(true);
  expect(chatCall.imageCount).toBe(1);

  const history = JSON.parse(chatCall.history || '[]');
  expect(history.length).toBeGreaterThanOrEqual(2);
  expect(history[0].role).toBe('user');
  expect(history[1].role).toBe('assistant');
  expect(history.length).toBeLessThanOrEqual(12);
});

test('guided quick action sends a follow-up', async ({ cleanPage }) => {
  const { page, mockApi } = cleanPage;

  await analyzeImageForChat(page);

  await expect(page.locator('#chatQuickActions')).toContainText('Still not fixed');
  await page.getByRole('button', { name: 'Still not fixed' }).click();

  await expect(page.locator('#chatLog')).toContainText('It is still not fixed. What should I try next?');
  await expect(page.locator('#chatLog')).toContainText('Here is a mocked follow-up answer.');
  expect(mockApi.chat).toHaveLength(1);
  expect(mockApi.chat[0].message).toBe('It is still not fixed. What should I try next?');
});
