const path = require('path');

const TEST_IMAGE = path.join(__dirname, '..', 'fixtures', 'test-image.png');
const TEST_IMAGE_2 = path.join(__dirname, '..', 'fixtures', 'test-image-2.png');
const NOT_IMAGE = path.join(__dirname, '..', 'fixtures', 'not-image.txt');

const DEFAULT_CONFIG = {
  success: true,
  config: {
    configured: true,
    codingConfigured: true,
    maxUploadMB: 10,
    maxQuestionLength: 2000,
    maxChatMessageLength: 2000,
    maxHistoryMessages: 12,
    acceptedTypes: ['image/jpeg', 'image/png', 'image/webp', 'image/gif'],
    languages: [
      { code: 'auto', label: 'Auto-detect', nativeLabel: 'Auto-detect' },
      { code: 'en', label: 'English', nativeLabel: 'English' },
      { code: 'ur', label: 'Urdu', nativeLabel: 'اردو', rtl: true },
      { code: 'ur-latn', label: 'Roman Urdu', nativeLabel: 'Roman Urdu' },
      { code: 'pa', label: 'Punjabi', nativeLabel: 'ਪੰਜਾਬੀ' },
      { code: 'ps', label: 'Pashto', nativeLabel: 'پښتو', rtl: true },
      { code: 'sd', label: 'Sindhi', nativeLabel: 'سنڌي', rtl: true },
      { code: 'bal', label: 'Balochi', nativeLabel: 'بلوچی', rtl: true },
    ],
    agents: [
      { id: 'general', label: 'General' },
      { id: 'coding', label: 'Coding' },
    ],
  },
};

function analysisResponse(overrides = {}) {
  const analysis = {
    title: 'Mock analysis',
    category: 'general',
    summary: 'This is a mocked summary.',
    problem: 'A mocked problem was detected.',
    why: 'Mocked cause explanation.',
    evidence: ['Visible error text', 'Mocked observation'],
    steps: ['Step one', 'Step two'],
    quickFix: 'Try the quick mocked fix.',
    warning: 'Be careful before making changes.',
    prevention: 'Keep things updated.',
    confidence: { level: 'high', reason: 'Mocked confidence.' },
    followUp: ['Any more details?'],
    nextQuestion: 'Did that help?',
    verifyFixQuestion: 'Is the issue fixed now?',
    safetyLevel: 'low',
    isNewProblem: false,
    ...overrides,
  };
  return {
    success: true,
    analysis,
    meta: { processingMs: 1234, mode: 'analyze', hasImage: true, language: 'auto', agent: 'general', modelUsed: 'mock/model' },
  };
}

function chatResponse(overrides = {}) {
  const analysis = {
    title: 'Mock follow-up',
    category: 'general',
    summary: 'Mocked follow-up summary.',
    reply: 'Here is a mocked follow-up answer.',
    problem: 'Follow-up problem context.',
    why: 'Follow-up cause.',
    steps: ['Follow-up step 1'],
    quickFix: 'Follow-up quick fix.',
    warning: '',
    prevention: '',
    confidence: { level: 'medium', reason: 'Mocked follow-up.' },
    followUp: [],
    nextQuestion: 'Anything else?',
    verifyFixQuestion: '',
    safetyLevel: 'low',
    isNewProblem: false,
    ...overrides,
  };
  return {
    success: true,
    analysis,
    meta: { processingMs: 800, mode: 'chat', hasImage: false, language: 'auto', agent: 'general', modelUsed: 'mock/model' },
  };
}

async function installMockApi(page, options = {}) {
  const calls = { config: 0, analyze: [], chat: [] };
  const configBody = options.config || DEFAULT_CONFIG;
  const analyzeHandler = options.analyze;
  const chatHandler = options.chat;

  await page.route('**/api/config', async (route) => {
    calls.config += 1;
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(configBody) });
  });

  await page.route('**/api/analyze', async (route) => {
    const request = route.request();
    const postData = request.postDataBuffer();
    const headers = request.headers();
    const contentType = headers['content-type'] || '';
    const bodyText = postData ? postData.toString('latin1') : '';
    const record = {
      method: request.method(),
      contentType,
      hasImage: bodyText.includes('name="image"'),
      imageCount: (bodyText.match(/name="image"/g) || []).length,
      hasQuestion: bodyText.includes('name="question"'),
      question: extractMultipartField(bodyText, 'question'),
      language: extractMultipartField(bodyText, 'language'),
      agent: extractMultipartField(bodyText, 'agent'),
    };
    calls.analyze.push(record);

    if (analyzeHandler) {
      return analyzeHandler(route, record);
    }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(analysisResponse(options.analyzeOverrides || {})),
    });
  });

  await page.route('**/api/chat', async (route) => {
    const request = route.request();
    const postData = request.postDataBuffer();
    const headers = request.headers();
    const contentType = headers['content-type'] || '';
    const bodyText = postData ? postData.toString('latin1') : '';
    const record = {
      method: request.method(),
      contentType,
      hasImage: bodyText.includes('name="image"'),
      imageCount: (bodyText.match(/name="image"/g) || []).length,
      hasMessage: bodyText.includes('name="message"'),
      message: extractMultipartField(bodyText, 'message'),
      history: extractMultipartField(bodyText, 'history'),
      language: extractMultipartField(bodyText, 'language'),
      agent: extractMultipartField(bodyText, 'agent'),
      newProblem: extractMultipartField(bodyText, 'newProblem'),
    };
    calls.chat.push(record);

    if (chatHandler) {
      return chatHandler(route, record);
    }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(chatResponse(options.chatOverrides || {})),
    });
  });

  return calls;
}

function extractMultipartField(bodyText, name) {
  // Multipart body is binary; latin1 preserves bytes. We extract simple text fields.
  const marker = `name="${name}"`;
  const idx = bodyText.indexOf(marker);
  if (idx === -1) return '';
  const after = bodyText.slice(idx);
  const sep = after.indexOf('\r\n\r\n');
  if (sep === -1) return '';
  const rest = after.slice(sep + 4);
  const end = rest.indexOf('\r\n--');
  const value = (end === -1 ? rest : rest.slice(0, end)).trim();
  return value;
}

function attachDiagnostics(page) {
  const consoleErrors = [];
  const pageErrors = [];
  const failedRequests = [];

  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => {
    pageErrors.push(String(err && err.message ? err.message : err));
  });
  page.on('requestfailed', (req) => {
    const url = req.url();
    const failure = req.failure();
    const errorText = failure ? failure.errorText : 'unknown';
    // Ignore aborted requests caused by intentional navigation/cancel during tests.
    if (errorText === 'net::ERR_ABORTED') return;
    failedRequests.push(`${req.method()} ${url} :: ${errorText}`);
  });

  return { consoleErrors, pageErrors, failedRequests };
}

function assertNoUnexpectedErrors(diagnostics) {
  const benignConsole = [
    /Failed to load resource: the server responded with a status of [45]\d\d/i, // mock error responses in error tests
    /favicon\.ico/i,
  ];
  const consoleErrors = diagnostics.consoleErrors.filter((m) => !benignConsole.some((r) => r.test(m)));
  const pageErrors = diagnostics.pageErrors;
  const failedRequests = diagnostics.failedRequests.filter((r) => !/favicon\.ico/i.test(r));
  return { consoleErrors, pageErrors, failedRequests };
}

module.exports = {
  TEST_IMAGE,
  TEST_IMAGE_2,
  NOT_IMAGE,
  DEFAULT_CONFIG,
  analysisResponse,
  chatResponse,
  installMockApi,
  attachDiagnostics,
  assertNoUnexpectedErrors,
};
