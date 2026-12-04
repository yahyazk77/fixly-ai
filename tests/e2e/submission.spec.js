const { test, expect } = require('../support/fixtures');
const { TEST_IMAGE, TEST_IMAGE_2, NOT_IMAGE } = require('../support/mockApi');

async function expectAnalysisResult(page) {
  await expect(page.locator('#resultStage')).toBeVisible();
  await expect(page.locator('#resultTitle')).toHaveText('Mock analysis');
  await expect(page.locator('#resultGrid')).toContainText(/mocked summary/i);
}

test('submits a text-only problem without an image', async ({ cleanPage }) => {
  const { page, mockApi } = cleanPage;

  await page.goto('/');
  await page.locator('#question').fill('My laptop shows no internet after connecting to Wi-Fi.');
  await page.getByRole('button', { name: /Analyze with FIXLY AI/ }).click();

  await expectAnalysisResult(page);
  expect(mockApi.analyze).toHaveLength(1);
  expect(mockApi.analyze[0].hasQuestion).toBe(true);
  expect(mockApi.analyze[0].hasImage).toBe(false);
  expect(mockApi.analyze[0].question).toContain('no internet');
});

test('submits an image-only problem', async ({ cleanPage }) => {
  const { page, mockApi } = cleanPage;

  await page.goto('/');
  await page.locator('#fileInput').setInputFiles(TEST_IMAGE);

  await expect(page.locator('#previewStage')).toBeVisible();
  await expect(page.locator('#fileName')).toHaveText('test-image.png');
  await page.getByRole('button', { name: /Analyze with FIXLY AI/ }).click();

  await expectAnalysisResult(page);
  expect(mockApi.analyze).toHaveLength(1);
  expect(mockApi.analyze[0].hasImage).toBe(true);
  expect(mockApi.analyze[0].imageCount).toBe(1);
  expect(mockApi.analyze[0].hasQuestion).toBe(false);
});

test('submits an image plus text problem', async ({ cleanPage }) => {
  const { page, mockApi } = cleanPage;

  await page.goto('/');
  await page.locator('#fileInput').setInputFiles(TEST_IMAGE);
  await page.locator('#question').fill('What does this error mean?');
  await page.locator('#languageSelect').selectOption('en');
  await page.locator('#agentSelect').selectOption('coding');
  await page.getByRole('button', { name: /Analyze with FIXLY AI/ }).click();

  await expectAnalysisResult(page);
  expect(mockApi.analyze).toHaveLength(1);
  expect(mockApi.analyze[0].hasImage).toBe(true);
  expect(mockApi.analyze[0].hasQuestion).toBe(true);
  expect(mockApi.analyze[0].question).toBe('What does this error mean?');
  expect(mockApi.analyze[0].language).toBe('en');
  expect(mockApi.analyze[0].agent).toBe('coding');
});

test('uploading a new image replaces the previous attachment', async ({ cleanPage }) => {
  const { page, mockApi } = cleanPage;

  await page.goto('/');
  await page.locator('#fileInput').setInputFiles(TEST_IMAGE);
  await expect(page.locator('#fileName')).toHaveText('test-image.png');
  await expect(page.locator('#previewImage')).toHaveAttribute('alt', /test-image\.png/);

  await page.locator('#fileInput').setInputFiles(TEST_IMAGE_2);
  await expect(page.locator('#fileName')).toHaveText('test-image-2.png');
  await expect(page.locator('#previewImage')).toHaveAttribute('alt', /test-image-2\.png/);

  await page.getByRole('button', { name: /Analyze with FIXLY AI/ }).click();
  await expectAnalysisResult(page);

  expect(mockApi.analyze).toHaveLength(1);
  expect(mockApi.analyze[0].imageCount).toBe(1);
  const body = await page.evaluate(() => document.body.innerText);
  expect(body).not.toContain('test-image.png');
});

test('rejects a non-image file with a visible message', async ({ cleanPage }) => {
  const { page, mockApi } = cleanPage;

  await page.goto('/');
  await page.locator('#fileInput').setInputFiles(NOT_IMAGE);

  await expect(page.locator('#toastRegion')).toContainText('Unsupported file type');
  await expect(page.locator('#previewStage')).toBeHidden();
  await expect(page.getByRole('button', { name: /Analyze with FIXLY AI/ })).toBeDisabled();
  expect(mockApi.analyze).toHaveLength(0);
});

test('new problem button resets the analyzer', async ({ cleanPage }) => {
  const { page } = cleanPage;

  await page.goto('/');
  await page.locator('#question').fill('Reset me after analysis.');
  await page.getByRole('button', { name: /Analyze with FIXLY AI/ }).click();
  await expectAnalysisResult(page);

  await page.getByRole('button', { name: /New problem/ }).click();
  await expect(page.locator('#analyzeForm')).toBeVisible();
  await expect(page.locator('#resultStage')).toBeHidden();
  await expect(page.locator('#question')).toHaveValue('');
  await expect(page.getByRole('button', { name: /Analyze with FIXLY AI/ })).toBeDisabled();
});
