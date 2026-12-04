const { test, expect } = require('../support/fixtures');
const { TEST_IMAGE, analysisResponse } = require('../support/mockApi');

const ERROR_BODY = JSON.stringify({
  success: false,
  error: { code: 'INTERNAL_ERROR', message: 'Mocked server failure.' },
});

test('shows the loading indicator while analysis is pending', async ({ cleanPage }) => {
  const { page } = cleanPage;
  let release;
  const gate = new Promise((resolve) => { release = resolve; });

  await page.unroute('**/api/analyze');
  await page.route('**/api/analyze', async (route) => {
    await gate;
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(analysisResponse()) });
  });

  await page.goto('/');
  await page.locator('#fileInput').setInputFiles(TEST_IMAGE);
  await page.getByRole('button', { name: /Analyze with FIXLY AI/ }).click();

  await expect(page.locator('#loadingStage')).toBeVisible();
  await expect(page.locator('#statusLabel')).toHaveText('Analyzing your image');
  await expect(page.locator('#elapsedTime')).toBeVisible();

  release();
  await expect(page.locator('#resultStage')).toBeVisible();
  await expect(page.locator('#loadingStage')).toBeHidden();
});

test('shows a server error message and retry recovers', async ({ cleanPage }) => {
  const { page } = cleanPage;

  await page.unroute('**/api/analyze');
  await page.route('**/api/analyze', async (route) => {
    await route.fulfill({ status: 500, contentType: 'application/json', body: ERROR_BODY });
  });

  await page.goto('/');
  await page.locator('#fileInput').setInputFiles(TEST_IMAGE);
  await page.getByRole('button', { name: /Analyze with FIXLY AI/ }).click();

  await expect(page.locator('#errorStage')).toBeVisible();
  await expect(page.locator('#errorTitle')).toHaveText('Something went wrong');
  await expect(page.locator('#errorMessage')).toContainText('Mocked server failure.');

  await page.unroute('**/api/analyze');
  await page.route('**/api/analyze', async (route) => {
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(analysisResponse()) });
  });

  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.locator('#resultStage')).toBeVisible();
  await expect(page.locator('#errorStage')).toBeHidden();
});

test('error reset button returns to the upload state', async ({ cleanPage }) => {
  const { page } = cleanPage;

  await page.unroute('**/api/analyze');
  await page.route('**/api/analyze', async (route) => {
    await route.fulfill({ status: 500, contentType: 'application/json', body: ERROR_BODY });
  });

  await page.goto('/');
  await page.locator('#fileInput').setInputFiles(TEST_IMAGE);
  await page.getByRole('button', { name: /Analyze with FIXLY AI/ }).click();
  await expect(page.locator('#errorStage')).toBeVisible();

  await page.getByRole('button', { name: 'Choose another image' }).click();

  await expect(page.locator('#dropzone')).toBeVisible();
  await expect(page.locator('#previewStage')).toBeHidden();
  await expect(page.locator('#errorStage')).toBeHidden();
});
