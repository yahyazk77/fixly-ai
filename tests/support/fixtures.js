const { test: base, expect } = require('@playwright/test');
const { installMockApi, attachDiagnostics, assertNoUnexpectedErrors } = require('./mockApi');

const test = base.extend({
  mockApi: [
    async ({ page }, use) => {
      const calls = await installMockApi(page);
      await use(calls);
    },
    { scope: 'test' },
  ],

  diagnostics: [
    async ({ page }, use) => {
      const diagnostics = attachDiagnostics(page);
      await use(diagnostics);
    },
    { scope: 'test' },
  ],

  cleanPage: [
    async ({ page, mockApi, diagnostics }, use) => {
      await use({ page, mockApi, diagnostics });

      const clean = assertNoUnexpectedErrors(diagnostics);
      expect(clean.consoleErrors, `Unexpected console errors: ${clean.consoleErrors.join(' | ')}`).toEqual([]);
      expect(clean.pageErrors, `Unexpected page errors: ${clean.pageErrors.join(' | ')}`).toEqual([]);
      expect(clean.failedRequests, `Failed network requests: ${clean.failedRequests.join(' | ')}`).toEqual([]);
    },
    { scope: 'test' },
  ],
});

module.exports = { test, expect };
