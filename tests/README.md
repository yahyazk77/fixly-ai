# FIXLY AI Playwright E2E tests

## Default mocked run

The default suite mocks `/api/config`, `/api/analyze`, and `/api/chat`, so it does not
call the AI provider or spend credits. It runs on desktop Chromium and mobile Chromium.

```powershell
npm run test:e2e
```

The HTML report is generated at `playwright-report/index.html`. Failure screenshots,
traces, and videos are saved under `test-results/`.

To open the last HTML report:

```powershell
npm run test:report
```

To run with the Playwright UI:

```powershell
npm run test:e2e:ui
```

## Real AI integration test (optional)

The live integration test is excluded from the default run. Run it only when the
server has a configured AI provider:

```powershell
$env:REAL_AI_TESTS='1'; npx playwright test --project=desktop-chromium tests/real-ai
```

It skips itself when `/api/config` reports `configured: false`. It never reads, logs,
or exposes the API key.

## Layout

- `tests/e2e/` — deterministic UI tests with mocked API responses
- `tests/real-ai/` — optional live AI integration test
- `tests/support/` — fixtures, mock helpers, and diagnostics
- `tests/fixtures/` — local image/non-image upload fixtures

Browser binaries were already installed in `%LOCALAPPDATA%\ms-playwright`. No duplicate
Playwright installation is required.
