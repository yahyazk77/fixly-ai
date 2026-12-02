'use strict';

/**
 * FIXLY AI — frontend controller
 *
 * The page is a small state machine:
 *   idle -> selected -> analyzing -> result | error -> (reset) idle
 *
 * All AI text is treated as untrusted and inserted with DOM text nodes only.
 * No AI response is ever written through innerHTML.
 */

(() => {
  const ALLOWED_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
  const CLIENT_TIMEOUT_MS = 90_000;
  const DEFAULT_MAX_UPLOAD_MB = 10;
  const DEFAULT_MAX_QUESTION = 700;

  const state = {
    file: null,
    previewUrl: null,
    status: 'idle',
    controller: null,
    abortReason: null,
    elapsedTimer: null,
    stageTimer: null,
    stageIndex: 0,
    startedAt: 0,
    lastResult: null,
    dragDepth: 0,
    config: {
      configured: null,
      maxUploadMB: DEFAULT_MAX_UPLOAD_MB,
      maxQuestionLength: DEFAULT_MAX_QUESTION,
    },
  };

  const els = {};
  const reduceMotion = () =>
    window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const ICONS = {
    eye: '<svg viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="M2 10s2.8-5 8-5 8 5 8 5-2.8 5-8 5-8-5-8-5Z" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/><circle cx="10" cy="10" r="2.3" stroke="currentColor" stroke-width="1.3"/></svg>',
    problem: '<svg viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="M10 2.8 18 17H2L10 2.8Z" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/><path d="M10 7.5v4" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/><circle cx="10" cy="14.3" r="0.8" fill="currentColor"/></svg>',
    why: '<svg viewBox="0 0 20 20" fill="none" aria-hidden="true"><circle cx="10" cy="10" r="7" stroke="currentColor" stroke-width="1.3"/><path d="M7.9 7.7a2.2 2.2 0 1 1 2.9 2.1c-.6.2-.8.7-.8 1.3v.4" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/><circle cx="10" cy="14" r="0.8" fill="currentColor"/></svg>',
    steps: '<svg viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="M7 5.5h9M7 10h9M7 14.5h9" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/><path d="M4 5.5h.01M4 10h.01M4 14.5h.01" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>',
    quick: '<svg viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="M11 2.5 4.5 11H9l-.8 6.5 7.3-9H10.8L11 2.5Z" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/></svg>',
    warning: '<svg viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="M10 2.5 17.5 6v4.6c0 3.7-3 6.7-7.5 7.9-4.5-1.2-7.5-4.2-7.5-7.9V6L10 2.5Z" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/><path d="M10 7v4" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/><circle cx="10" cy="13.7" r="0.8" fill="currentColor"/></svg>',
    check: '<svg viewBox="0 0 20 20" fill="none" aria-hidden="true"><circle cx="10" cy="10" r="8" stroke="currentColor" stroke-width="1.3"/><path d="m6.5 10.2 2.4 2.4 4.8-5.2" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    error: '<svg viewBox="0 0 20 20" fill="none" aria-hidden="true"><circle cx="10" cy="10" r="8" stroke="currentColor" stroke-width="1.3"/><path d="M10 6v4.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><circle cx="10" cy="13.8" r="0.9" fill="currentColor"/></svg>',
  };

  const CARD_LABELS = {
    summary: 'What I found',
    problem: 'The problem',
    why: 'Why this happens',
    steps: 'What you should do',
    quickFix: 'Quick fix',
    warning: 'Important',
  };

  document.addEventListener('DOMContentLoaded', initializeApp);

  /* ------------------------------------------------------------------------
     Bootstrap
     ------------------------------------------------------------------------ */

  function initializeApp() {
    cacheElements();
    bindEvents();
    setCurrentYear();
    setupHeader();
    setupNavigation();
    setupRevealAnimations();
    setupActiveSection();
    fetchConfig();

    if (els.fileInput) els.fileInput.setAttribute('tabindex', '-1');
    updateCharCount();
    setShellState('idle');
  }

  function cacheElements() {
    const ids = [
      'siteHeader', 'siteNav', 'navToggle',
      'fileInput', 'dropzone', 'uploadWrap', 'previewStage', 'previewImage',
      'fileName', 'fileMeta', 'changeImage', 'removeImage',
      'question', 'charCount', 'analyzeForm', 'analyzeBtn', 'analyzeBtnLabel',
      'configBanner', 'maxSizeLabel', 'analyzerShell', 'statusLabel',
      'loadingStage', 'loadingThumb', 'processList', 'elapsedTime', 'cancelBtn',
      'resultStage', 'resultTitle', 'resultCategory', 'resultTiming',
      'resultConfidence', 'confidenceBars', 'confidenceLabel', 'confidenceReason',
      'resultGrid', 'resultEmpty', 'followUpList', 'analyzeAnother', 'copyResult',
      'errorStage', 'errorTitle', 'errorMessage', 'retryBtn', 'errorResetBtn',
      'toastRegion', 'currentYear',
    ];

    for (const id of ids) {
      els[id] = document.getElementById(id);
    }

    els.navLinks = Array.from(document.querySelectorAll('.site-nav a'));
    els.processItems = els.processList ? Array.from(els.processList.children) : [];
    els.cardTemplate = null;
  }

  function bindEvents() {
    els.fileInput.addEventListener('change', () => {
      const file = els.fileInput.files && els.fileInput.files[0];
      if (file) handleFileSelection(file);
      // Allow selecting the same file again after removal.
      els.fileInput.value = '';
    });

    els.dropzone.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        els.fileInput.click();
      }
    });

    els.changeImage.addEventListener('click', () => els.fileInput.click());
    els.removeImage.addEventListener('click', () => resetApp());

    els.analyzeForm.addEventListener('submit', (event) => {
      event.preventDefault();
      analyzeImage();
    });

    els.question.addEventListener('input', updateCharCount);

    document.querySelectorAll('[data-question]').forEach((button) => {
      button.addEventListener('click', () => applyQuestion(button.dataset.question, button));
    });

    els.cancelBtn.addEventListener('click', cancelAnalysis);
    els.retryBtn.addEventListener('click', () => {
      if (!state.file) {
        resetApp();
        return;
      }
      analyzeImage();
    });
    els.errorResetBtn.addEventListener('click', () => {
      resetApp();
      scrollToAnalyzer();
    });
    els.analyzeAnother.addEventListener('click', () => {
      resetApp();
      scrollToAnalyzer();
    });
    els.copyResult.addEventListener('click', copyAnalysis);

    bindDropZone();
    bindPaste();
    bindPageDropGuard();

    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && els.siteNav.classList.contains('is-open')) {
        closeNavigation();
        els.navToggle.focus();
      }
    });

    window.addEventListener('resize', () => {
      if (window.innerWidth > 860) closeNavigation();
    }, { passive: true });
  }

  function setCurrentYear() {
    if (els.currentYear) els.currentYear.textContent = String(new Date().getFullYear());
  }

  /* ------------------------------------------------------------------------
     Header / navigation
     ------------------------------------------------------------------------ */

  function setupHeader() {
    const onScroll = () => {
      els.siteHeader.classList.toggle('is-scrolled', window.scrollY > 12);
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
  }

  function setupNavigation() {
    els.navToggle.addEventListener('click', () => {
      if (els.siteNav.classList.contains('is-open')) closeNavigation();
      else openNavigation();
    });

    els.navLinks.forEach((link) => {
      link.addEventListener('click', closeNavigation);
    });

    document.addEventListener('click', (event) => {
      if (!els.siteNav.classList.contains('is-open')) return;
      if (els.siteNav.contains(event.target) || els.navToggle.contains(event.target)) return;
      closeNavigation();
    });
  }

  function openNavigation() {
    els.siteNav.classList.add('is-open');
    els.navToggle.setAttribute('aria-expanded', 'true');
    els.navToggle.setAttribute('aria-label', 'Close navigation menu');
    document.body.classList.add('nav-open');
  }

  function closeNavigation() {
    if (!els.siteNav.classList.contains('is-open')) return;
    els.siteNav.classList.remove('is-open');
    els.navToggle.setAttribute('aria-expanded', 'false');
    els.navToggle.setAttribute('aria-label', 'Open navigation menu');
    document.body.classList.remove('nav-open');
  }

  function setupActiveSection() {
    if (!('IntersectionObserver' in window)) return;

    const sections = ['home', 'how-it-works', 'examples', 'about']
      .map((id) => document.getElementById(id))
      .filter(Boolean);

    const linkForHash = (id) => document.querySelector(`.nav-link[href="#${id}"]`);

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          els.navLinks.forEach((link) => {
            const isActive = link === linkForHash(entry.target.id);
            link.classList.toggle('is-active', isActive);
            if (isActive) link.setAttribute('aria-current', 'true');
            else link.removeAttribute('aria-current');
          });
        });
      },
      { rootMargin: '-42% 0px -50% 0px', threshold: 0 },
    );

    sections.forEach((section) => observer.observe(section));
  }

  function setupRevealAnimations() {
    if (!('IntersectionObserver' in window) || reduceMotion()) return;

    const items = document.querySelectorAll('.reveal');
    if (!items.length) return;

    document.body.classList.add('js-reveal');

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          entry.target.classList.add('is-visible');
          observer.unobserve(entry.target);
        });
      },
      { threshold: 0.12, rootMargin: '0px 0px -40px 0px' },
    );

    items.forEach((item) => observer.observe(item));
  }

  /* ------------------------------------------------------------------------
     Configuration
     ------------------------------------------------------------------------ */

  async function fetchConfig() {
    try {
      const response = await fetch('/api/config', {
        headers: { Accept: 'application/json' },
        cache: 'no-store',
      });
      if (!response.ok) return;

      const data = await response.json();
      if (!data || !data.success || !data.config) return;

      const { configured, maxUploadMB, maxQuestionLength } = data.config;
      state.config.configured = configured === true;
      if (Number.isFinite(maxUploadMB) && maxUploadMB > 0) {
        state.config.maxUploadMB = maxUploadMB;
        els.maxSizeLabel.textContent = `${maxUploadMB} MB`;
      }
      if (Number.isFinite(maxQuestionLength) && maxQuestionLength > 0) {
        state.config.maxQuestionLength = maxQuestionLength;
        els.question.maxLength = maxQuestionLength;
        updateCharCount();
      }

      els.configBanner.hidden = state.config.configured !== false;
    } catch {
      // The UI still works; a failed request will show a friendly error.
    }
  }

  /* ------------------------------------------------------------------------
     File selection and validation
     ------------------------------------------------------------------------ */

  function validateImage(file) {
    if (!file) {
      return { ok: false, message: 'Please choose an image to analyze.' };
    }

    if (!ALLOWED_TYPES.has(file.type)) {
      return {
        ok: false,
        message: 'Unsupported file type. Please upload a JPG, PNG, WebP, or GIF image.',
      };
    }

    if (file.size === 0) {
      return { ok: false, message: 'That file is empty. Please choose a valid image.' };
    }

    const maxBytes = state.config.maxUploadMB * 1024 * 1024;
    if (file.size > maxBytes) {
      return {
        ok: false,
        message: `That image is too large. The maximum size is ${state.config.maxUploadMB} MB.`,
      };
    }

    return { ok: true };
  }

  function handleFileSelection(file) {
    if (state.status === 'analyzing') {
      showToast('Please wait for the current analysis to finish.', 'info');
      return;
    }

    const validation = validateImage(file);
    if (!validation.ok) {
      showToast(validation.message, 'error');
      return;
    }

    if (state.status === 'result' || state.status === 'error') {
      resetApp({ focus: false });
    }

    revokePreviewUrl();

    state.file = file;
    state.previewUrl = URL.createObjectURL(file);
    state.status = 'selected';

    els.previewImage.src = state.previewUrl;
    els.previewImage.alt = `Preview of ${file.name}`;
    els.fileName.textContent = file.name;

    const format = (file.type.split('/')[1] || 'image').toUpperCase();
    els.fileMeta.textContent = `${format} · ${formatBytes(file.size)}`;

    els.previewImage.onload = () => {
      if (!state.file) return;
      els.fileMeta.textContent = `${format} · ${formatBytes(state.file.size)} · ${els.previewImage.naturalWidth}×${els.previewImage.naturalHeight}`;
    };

    els.previewImage.onerror = () => {
      showToast('That image could not be previewed. It may be damaged.', 'error');
      resetApp();
    };

    els.dropzone.hidden = true;
    els.previewStage.hidden = false;
    els.analyzeForm.hidden = false;
    els.loadingStage.hidden = true;
    els.resultStage.hidden = true;
    els.errorStage.hidden = true;

    setShellState('selected');
    els.analyzeBtn.disabled = false;
    els.statusLabel.textContent = 'Image ready';

    els.analyzeBtn.scrollIntoView({ behavior: reduceMotion() ? 'auto' : 'smooth', block: 'nearest' });
  }

  function revokePreviewUrl() {
    if (state.previewUrl) {
      URL.revokeObjectURL(state.previewUrl);
      state.previewUrl = null;
    }
  }

  function formatBytes(bytes) {
    if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }

  /* ------------------------------------------------------------------------
     Drag, drop, paste
     ------------------------------------------------------------------------ */

  function bindDropZone() {
    const zone = els.dropzone;

    zone.addEventListener('dragenter', (event) => {
      event.preventDefault();
      state.dragDepth += 1;
      zone.classList.add('is-dragging');
    });

    zone.addEventListener('dragover', (event) => {
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
    });

    zone.addEventListener('dragleave', (event) => {
      event.preventDefault();
      state.dragDepth = Math.max(0, state.dragDepth - 1);
      if (state.dragDepth === 0) zone.classList.remove('is-dragging');
    });

    zone.addEventListener('drop', (event) => {
      event.preventDefault();
      state.dragDepth = 0;
      zone.classList.remove('is-dragging');

      const files = event.dataTransfer && event.dataTransfer.files;
      if (files && files.length > 1) {
        showToast('Please drop a single image at a time.', 'info');
      }
      const file = files && files[0];
      if (file) handleFileSelection(file);
    });
  }

  function bindPaste() {
    document.addEventListener('paste', (event) => {
      if (!event.clipboardData) return;

      const items = Array.from(event.clipboardData.items || []);
      const imageItem = items.find((item) => item.kind === 'file' && item.type.startsWith('image/'));

      if (!imageItem) return;
      const file = imageItem.getAsFile();
      if (!file) return;

      event.preventDefault();

      if (state.status === 'analyzing') {
        showToast('Please wait for the current analysis to finish.', 'info');
        return;
      }

      const namedFile = file.name && file.name !== 'image.png'
        ? file
        : new File([file], `pasted-image.${(file.type.split('/')[1] || 'png')}`, { type: file.type });

      handleFileSelection(namedFile);
      showToast('Pasted image is ready to analyze.', 'success');
    });
  }

  function bindPageDropGuard() {
    const guard = (event) => {
      const types = event.dataTransfer && Array.from(event.dataTransfer.types || []);
      if (!types || !types.includes('Files')) return;
      if (els.dropzone.contains(event.target)) return;
      event.preventDefault();
    };

    document.addEventListener('dragover', guard);
    document.addEventListener('drop', (event) => {
      guard(event);
    });
  }

  /* ------------------------------------------------------------------------
     Question
     ------------------------------------------------------------------------ */

  function updateCharCount() {
    if (!els.question || !els.charCount) return;
    const max = Number(els.question.maxLength) > 0 ? Number(els.question.maxLength) : DEFAULT_MAX_QUESTION;
    els.charCount.textContent = `${els.question.value.length} / ${max}`;
  }

  function applyQuestion(text, sourceButton) {
    if (!text) return;

    if (state.status === 'analyzing') {
      showToast('Please wait for the current analysis to finish.', 'info');
      return;
    }

    els.question.value = String(text).slice(0, state.config.maxQuestionLength);
    updateCharCount();
    els.question.focus({ preventScroll: true });

    if (sourceButton && sourceButton.closest('.example-card')) {
      scrollToAnalyzer();
      showToast(
        state.file ? 'Prompt added. Your image is ready to analyze.' : 'Prompt added. Add an image to analyze it.',
        'info',
      );
    }
  }

  /* ------------------------------------------------------------------------
     Analysis flow
     ------------------------------------------------------------------------ */

  async function analyzeImage() {
    if (state.status === 'analyzing') return;

    if (!state.file) {
      showToast('Choose an image first, then start the analysis.', 'error');
      scrollToAnalyzer();
      return;
    }

    const validation = validateImage(state.file);
    if (!validation.ok) {
      showToast(validation.message, 'error');
      return;
    }

    const question = els.question.value.trim().slice(0, state.config.maxQuestionLength);
    const controller = new AbortController();
    state.controller = controller;
    state.abortReason = null;

    startAnalyzingUI();

    const timeoutId = setTimeout(() => {
      state.abortReason = 'timeout';
      controller.abort();
    }, CLIENT_TIMEOUT_MS);

    const body = new FormData();
    body.append('image', state.file, state.file.name);
    if (question) body.append('question', question);

    try {
      const response = await fetch('/api/analyze', {
        method: 'POST',
        body,
        signal: controller.signal,
        headers: { Accept: 'application/json' },
      });

      const raw = await response.text();
      let data = null;
      try {
        data = raw ? JSON.parse(raw) : null;
      } catch {
        data = null;
      }

      if (!response.ok || !data || data.success !== true) {
        const serverMessage = data && data.error && data.error.message;
        const error = new Error(serverMessage || friendlyStatusMessage(response.status));
        error.code = data && data.error && data.error.code;
        error.status = response.status;
        throw error;
      }

      if (!data.analysis || typeof data.analysis !== 'object') {
        throw new Error('The analysis came back incomplete. Please try again.');
      }

      state.lastResult = {
        analysis: data.analysis,
        meta: data.meta && typeof data.meta === 'object' ? data.meta : {},
      };

      renderAnalysis(data.analysis, state.lastResult.meta);
      showResultUI();
    } catch (error) {
      handleAnalysisError(error);
    } finally {
      clearTimeout(timeoutId);
      state.controller = null;
    }
  }

  function startAnalyzingUI() {
    state.status = 'analyzing';
    state.startedAt = Date.now();
    state.stageIndex = 0;
    state.abortReason = null;

    els.analyzeForm.hidden = true;
    els.resultStage.hidden = true;
    els.errorStage.hidden = true;
    els.loadingStage.hidden = false;
    els.loadingStage.classList.add('is-active');

    els.loadingThumb.src = state.previewUrl || '';
    els.loadingThumb.alt = state.file ? `Preview of ${state.file.name}` : '';

    els.analyzeBtn.disabled = true;
    els.analyzeBtn.classList.add('is-loading');
    els.analyzeBtnLabel.textContent = 'Analyzing image';

    setShellState('analyzing');
    els.statusLabel.textContent = 'Analyzing your image';

    els.elapsedTime.textContent = '0:00';
    els.processItems.forEach((item, index) => item.classList.toggle('active', index === 0));

    state.elapsedTimer = window.setInterval(() => {
      const seconds = Math.floor((Date.now() - state.startedAt) / 1000);
      const minutes = Math.floor(seconds / 60);
      const remainder = seconds % 60;
      els.elapsedTime.textContent = `${minutes}:${String(remainder).padStart(2, '0')}`;
    }, 500);

    state.stageTimer = window.setInterval(() => {
      if (state.stageIndex >= els.processItems.length - 1) return;
      state.stageIndex += 1;
      els.processItems.forEach((item, index) => item.classList.toggle('active', index === state.stageIndex));
    }, 2800);
  }

  function stopLoadingTimers() {
    if (state.elapsedTimer) {
      window.clearInterval(state.elapsedTimer);
      state.elapsedTimer = null;
    }
    if (state.stageTimer) {
      window.clearInterval(state.stageTimer);
      state.stageTimer = null;
    }
    els.loadingStage.classList.remove('is-active');
  }

  function showResultUI() {
    stopLoadingTimers();
    state.status = 'result';

    els.loadingStage.hidden = true;
    els.analyzeForm.hidden = true;
    els.errorStage.hidden = true;
    els.resultStage.hidden = false;

    resetAnalyzeButton();
    setShellState('result');
    els.statusLabel.textContent = 'Analysis complete';

    requestAnimationFrame(() => {
      els.resultStage.focus({ preventScroll: true });
      els.resultStage.scrollIntoView({
        behavior: reduceMotion() ? 'auto' : 'smooth',
        block: 'start',
      });
    });
  }

  function handleAnalysisError(error) {
    if (error && error.name === 'AbortError') {
      if (state.abortReason === 'cancel') {
        restoreSelectedState();
        showToast('Analysis cancelled.', 'info');
        return;
      }

      if (state.abortReason === 'reset') {
        return;
      }

      showError(
        'FIXLY AI took too long to finish. Please try again — a smaller or clearer image usually helps.',
        { title: 'The analysis timed out' },
      );
      return;
    }

    if (!navigator.onLine) {
      showError(
        'You appear to be offline. Check your connection, then try again.',
        { title: 'No connection' },
      );
      return;
    }

    if (window.location.protocol === 'file:') {
      showError(
        'The FIXLY AI server is not running. Start it with "npm start" and open http://localhost:3000.',
        { title: 'Server not reachable' },
      );
      return;
    }

    if (error instanceof TypeError) {
      showError(
        "We couldn't reach the FIXLY AI server. Check your connection and try again.",
        { title: 'Connection problem' },
      );
      return;
    }

    showError(error && error.message ? error.message : 'Something went wrong while analyzing your image. Please try again.', {
      code: error && error.code,
    });
  }

  function showError(message, { title, code } = {}) {
    stopLoadingTimers();
    state.status = 'error';

    els.loadingStage.hidden = true;
    els.analyzeForm.hidden = true;
    els.resultStage.hidden = true;
    els.errorStage.hidden = false;

    resetAnalyzeButton();
    setShellState('error');

    let resolvedTitle = title;
    if (!resolvedTitle) {
      if (code === 'AI_NOT_CONFIGURED') resolvedTitle = 'FIXLY AI needs an AI provider';
      else if (code === 'RATE_LIMITED') resolvedTitle = 'A short pause is needed';
      else if (code === 'AI_BUSY') resolvedTitle = 'The AI service is busy';
      else resolvedTitle = 'Something went wrong';

      if (code === 'AI_NOT_CONFIGURED') els.configBanner.hidden = false;
    }

    els.errorTitle.textContent = resolvedTitle;
    els.errorMessage.textContent = message;
    els.statusLabel.textContent = 'Analysis interrupted';
    els.errorStage.tabIndex = -1;

    requestAnimationFrame(() => {
      els.errorStage.focus({ preventScroll: true });
      els.errorStage.scrollIntoView({
        behavior: reduceMotion() ? 'auto' : 'smooth',
        block: 'center',
      });
    });
  }

  function restoreSelectedState() {
    stopLoadingTimers();
    state.status = 'selected';

    els.loadingStage.hidden = true;
    els.errorStage.hidden = true;
    els.resultStage.hidden = true;
    els.analyzeForm.hidden = false;
    els.previewStage.hidden = false;

    resetAnalyzeButton();
    setShellState('selected');
    els.statusLabel.textContent = 'Image ready';
  }

  function cancelAnalysis() {
    if (state.controller) {
      state.abortReason = 'cancel';
      state.controller.abort();
      return;
    }

    if (state.status === 'selected') {
      restoreSelectedState();
    }
  }

  function resetAnalyzeButton() {
    els.analyzeBtn.classList.remove('is-loading');
    els.analyzeBtn.disabled = !state.file;
    els.analyzeBtnLabel.textContent = 'Analyze with FIXLY AI';
  }

  function resetApp({ focus = true } = {}) {
    if (state.controller) {
      state.abortReason = 'reset';
      state.controller.abort();
      state.controller = null;
    }

    stopLoadingTimers();
    revokePreviewUrl();

    state.file = null;
    state.status = 'idle';
    state.stageIndex = 0;
    state.lastResult = null;

    els.fileInput.value = '';
    els.previewImage.onload = null;
    els.previewImage.onerror = null;
    els.previewImage.removeAttribute('src');
    els.previewImage.alt = 'Preview of the selected image';
    els.fileName.textContent = 'image';
    els.fileMeta.textContent = '—';

    els.dropzone.hidden = false;
    els.previewStage.hidden = true;
    els.analyzeForm.hidden = false;
    els.loadingStage.hidden = true;
    els.resultStage.hidden = true;
    els.errorStage.hidden = true;

    els.resultGrid.replaceChildren();
    els.resultEmpty.hidden = true;
    els.followUpList.replaceChildren();
    els.resultCategory.hidden = true;
    els.resultTiming.hidden = true;
    els.resultConfidence.hidden = true;
    els.confidenceReason.hidden = true;

    els.question.value = '';
    updateCharCount();
    resetAnalyzeButton();
    setShellState('idle');
    els.statusLabel.textContent = 'Ready for an image';

    if (focus) {
      requestAnimationFrame(() => els.dropzone.focus({ preventScroll: true }));
    }
  }

  function setShellState(name) {
    els.analyzerShell.classList.remove('is-analyzing', 'is-result', 'is-error');
    if (name === 'analyzing') els.analyzerShell.classList.add('is-analyzing');
    if (name === 'result') els.analyzerShell.classList.add('is-result');
    if (name === 'error') els.analyzerShell.classList.add('is-error');
  }

  function friendlyStatusMessage(status) {
    if (status === 413) return 'That image is too large. Please upload a smaller image.';
    if (status === 429) return 'You have reached the analysis limit. Please wait a few minutes and try again.';
    if (status === 404 || status === 405) return 'The analysis service is not available. Please restart the application.';
    if (status >= 500) return 'The AI service is temporarily unavailable. Please try again in a moment.';
    return 'Something went wrong while analyzing your image. Please try again.';
  }

  /* ------------------------------------------------------------------------
     Rendering the structured result
     ------------------------------------------------------------------------ */

  function renderAnalysis(analysis, meta) {
    els.resultGrid.replaceChildren();
    els.resultEmpty.hidden = true;
    els.followUpList.replaceChildren();

    const title = typeof analysis.title === 'string' && analysis.title.trim()
      ? analysis.title.trim()
      : 'Your image, explained';
    els.resultTitle.textContent = title;

    const category = typeof analysis.category === 'string' ? analysis.category.trim() : '';
    if (category) {
      els.resultCategory.textContent = category;
      els.resultCategory.hidden = false;
    } else {
      els.resultCategory.hidden = true;
    }

    if (meta && Number.isFinite(meta.processingMs) && meta.processingMs > 0) {
      const seconds = meta.processingMs / 1000;
      els.resultTiming.textContent = seconds < 1
        ? `Analyzed in ${Math.round(meta.processingMs)} ms`
        : `Analyzed in ${seconds.toFixed(1)} s`;
      els.resultTiming.hidden = false;
    } else {
      els.resultTiming.hidden = true;
    }

    renderConfidence(analysis.confidence);

    const summary = textValue(analysis.summary);
    const problem = textValue(analysis.problem);
    const why = textValue(analysis.why);
    const quickFix = textValue(analysis.quickFix);
    const warning = textValue(analysis.warning);
    const steps = Array.isArray(analysis.steps)
      ? analysis.steps.map(textValue).filter(Boolean).slice(0, 15)
      : [];

    let delay = 0;
    const appendCard = (key, content, options = {}) => {
      const card = createResultCard(key, content, { ...options, delay });
      els.resultGrid.appendChild(card);
      delay += 65;
    };

    if (summary) appendCard('summary', summary, { wide: true });
    if (problem) appendCard('problem', problem, { wide: !why });
    if (why) appendCard('why', why, { wide: !problem });
    if (steps.length) appendCard('steps', steps, { wide: true, isSteps: true });
    if (quickFix) appendCard('quickFix', quickFix, { wide: !warning });
    if (warning) appendCard('warning', warning, { wide: !quickFix });

    const isPlainText = analysis.format === 'text';
    const needsMoreInfo = analysis.needsMoreInfo === true || (!isPlainText && !problem && steps.length === 0);
    if (needsMoreInfo) {
      const followUp = Array.isArray(analysis.followUp)
        ? analysis.followUp.map(textValue).filter(Boolean).slice(0, 6)
        : [];

      const items = followUp.length
        ? followUp
        : [
            'A sharper or wider image',
            'The full error message or label',
            'What you were doing when the problem appeared',
          ];

      els.followUpList.replaceChildren(
        ...items.map((item) => {
          const li = document.createElement('li');
          li.textContent = item;
          return li;
        }),
      );
      els.resultEmpty.hidden = false;
    }

    if (!els.resultGrid.children.length && !summary) {
      els.resultEmpty.hidden = false;
      els.followUpList.replaceChildren(
        ...['A clearer image', 'The full error message', 'A screenshot showing more context'].map((item) => {
          const li = document.createElement('li');
          li.textContent = item;
          return li;
        }),
      );
    }
  }

  function renderConfidence(confidence) {
    const level = confidence && ['low', 'medium', 'high'].includes(confidence.level)
      ? confidence.level
      : null;
    const reason = confidence && typeof confidence.reason === 'string' ? confidence.reason.trim() : '';

    if (level) {
      els.confidenceBars.className = `confidence-bars confidence-${level}`;
      els.confidenceLabel.textContent = `${level.charAt(0).toUpperCase()}${level.slice(1)} confidence`;
      els.resultConfidence.hidden = false;
      if (reason) {
        els.confidenceReason.textContent = `Why ${level} confidence: ${reason}`;
        els.confidenceReason.hidden = false;
      } else {
        els.confidenceReason.hidden = true;
      }
      return;
    }

    els.resultConfidence.hidden = true;
    if (reason) {
      els.confidenceReason.textContent = reason;
      els.confidenceReason.hidden = false;
    } else {
      els.confidenceReason.hidden = true;
    }
  }

  function createResultCard(key, content, { wide = false, isSteps = false, delay = 0 } = {}) {
    const card = document.createElement('article');
    card.className = `result-card card-${key === 'quickFix' ? 'quick' : key === 'summary' ? 'found' : key}`;
    if (wide) card.classList.add('span-2');
    card.style.setProperty('--delay', `${delay}ms`);

    const head = document.createElement('div');
    head.className = 'card-head';

    const icon = document.createElement('span');
    icon.className = 'card-icon';
    icon.innerHTML = ICONS[key] || (key === 'quickFix' ? ICONS.quick : ICONS.check);

    const label = document.createElement('span');
    label.className = 'card-label';
    label.textContent = CARD_LABELS[key] || key;

    head.append(icon, label);

    const contentEl = document.createElement('div');
    contentEl.className = 'card-content';

    if (isSteps && Array.isArray(content)) {
      const list = document.createElement('ol');
      list.className = 'solution-steps';
      content.forEach((step) => {
        const li = document.createElement('li');
        const body = document.createElement('div');
        body.className = 'steps-body';
        renderRichText(body, step);
        li.appendChild(body);
        list.appendChild(li);
      });
      contentEl.appendChild(list);
    } else {
      renderRichText(contentEl, content);
    }

    card.append(head, contentEl);
    return card;
  }

  function textValue(value) {
    return typeof value === 'string' ? value.trim() : '';
  }

  /* ------------------------------------------------------------------------
     Safe, dependency-free rich text rendering
     ------------------------------------------------------------------------ */

  const INLINE_PATTERN = /(\*\*[^*\n]+\*\*|__[^_\n]+__|\*[^*\n]+\*|_[^_\n]+_|`[^`\n]+`|\[[^\]\n]+\]\(https?:\/\/[^\s)]+\)|https?:\/\/[^\s<>()]+)/g;

  function isSafeHttpUrl(value) {
    try {
      const url = new URL(value);
      return url.protocol === 'http:' || url.protocol === 'https:';
    } catch {
      return false;
    }
  }

  function appendInline(parent, rawText) {
    const text = String(rawText ?? '');
    INLINE_PATTERN.lastIndex = 0;

    let lastIndex = 0;
    let match;

    while ((match = INLINE_PATTERN.exec(text)) !== null) {
      if (match.index > lastIndex) {
        parent.appendChild(document.createTextNode(text.slice(lastIndex, match.index)));
      }

      const token = match[0];

      if (token.startsWith('**') || token.startsWith('__')) {
        const strong = document.createElement('strong');
        strong.textContent = token.slice(2, -2);
        parent.appendChild(strong);
      } else if (token.startsWith('`')) {
        const code = document.createElement('code');
        code.textContent = token.slice(1, -1);
        parent.appendChild(code);
      } else if (token.startsWith('[')) {
        const linkMatch = token.match(/^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/);
        if (linkMatch && isSafeHttpUrl(linkMatch[2])) {
          const anchor = document.createElement('a');
          anchor.href = linkMatch[2];
          anchor.textContent = linkMatch[1];
          anchor.target = '_blank';
          anchor.rel = 'noopener noreferrer nofollow';
          parent.appendChild(anchor);
        } else {
          parent.appendChild(document.createTextNode(token));
        }
      } else if (token.startsWith('http://') || token.startsWith('https://')) {
        const trimmed = token.replace(/[.,;:!?]+$/, '');
        if (isSafeHttpUrl(trimmed)) {
          const anchor = document.createElement('a');
          anchor.href = trimmed;
          anchor.textContent = trimmed;
          anchor.target = '_blank';
          anchor.rel = 'noopener noreferrer nofollow';
          parent.appendChild(anchor);
        } else {
          parent.appendChild(document.createTextNode(token));
        }
      } else {
        const em = document.createElement('em');
        em.textContent = token.slice(1, -1);
        parent.appendChild(em);
      }

      lastIndex = INLINE_PATTERN.lastIndex;
    }

    if (lastIndex < text.length) {
      parent.appendChild(document.createTextNode(text.slice(lastIndex)));
    }
  }

  function renderRichText(target, rawText) {
    const text = String(rawText ?? '').replace(/\r\n/g, '\n').trim();
    target.replaceChildren();
    if (!text) return;

    const lines = text.split('\n');
    let paragraph = [];
    let list = null;
    let listTag = null;
    let inCode = false;
    let codeBuffer = [];

    const flushParagraph = () => {
      if (!paragraph.length) return;
      const p = document.createElement('p');
      appendInline(p, paragraph.join(' '));
      target.appendChild(p);
      paragraph = [];
    };

    const closeList = () => {
      list = null;
      listTag = null;
    };

    const openList = (tag) => {
      if (listTag === tag && list) return;
      flushParagraph();
      closeList();
      list = document.createElement(tag);
      listTag = tag;
      target.appendChild(list);
    };

    const flushCode = () => {
      const pre = document.createElement('pre');
      const code = document.createElement('code');
      code.textContent = codeBuffer.join('\n');
      pre.appendChild(code);
      target.appendChild(pre);
      codeBuffer = [];
    };

    for (const rawLine of lines) {
      const line = rawLine;
      const trimmed = line.trim();

      if (inCode) {
        if (trimmed.startsWith('```')) {
          inCode = false;
          flushCode();
        } else {
          codeBuffer.push(line);
        }
        continue;
      }

      if (trimmed.startsWith('```')) {
        flushParagraph();
        closeList();
        inCode = true;
        codeBuffer = [];
        continue;
      }

      if (!trimmed) {
        flushParagraph();
        closeList();
        continue;
      }

      const headingMatch = trimmed.match(/^(#{1,4})\s+(.*)$/);
      if (headingMatch) {
        flushParagraph();
        closeList();
        const heading = document.createElement(headingMatch[1].length <= 2 ? 'h4' : 'h5');
        appendInline(heading, headingMatch[2]);
        target.appendChild(heading);
        continue;
      }

      if (/^>\s?/.test(trimmed)) {
        flushParagraph();
        closeList();
        const quote = document.createElement('blockquote');
        appendInline(quote, trimmed.replace(/^>\s?/, ''));
        target.appendChild(quote);
        continue;
      }

      if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
        flushParagraph();
        closeList();
        target.appendChild(document.createElement('hr'));
        continue;
      }

      const ordered = trimmed.match(/^\d+[.)]\s+(.*)$/);
      if (ordered) {
        openList('ol');
        const li = document.createElement('li');
        appendInline(li, ordered[1]);
        list.appendChild(li);
        continue;
      }

      const unordered = trimmed.match(/^[-*•]\s+(.*)$/);
      if (unordered) {
        openList('ul');
        const li = document.createElement('li');
        appendInline(li, unordered[1]);
        list.appendChild(li);
        continue;
      }

      if (list && list.lastElementChild) {
        list.lastElementChild.appendChild(document.createTextNode(' '));
        appendInline(list.lastElementChild, trimmed);
        continue;
      }

      paragraph.push(trimmed);
    }

    if (inCode) flushCode();
    flushParagraph();
  }

  /* ------------------------------------------------------------------------
     Copy result
     ------------------------------------------------------------------------ */

  async function copyAnalysis() {
    if (!state.lastResult) {
      showToast('There is no analysis to copy yet.', 'info');
      return;
    }

    const text = buildPlainText(state.lastResult.analysis);
    if (!text.trim()) {
      showToast('There is no analysis text to copy.', 'info');
      return;
    }

    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
      } else {
        fallbackCopy(text);
      }
      showToast('Analysis copied to the clipboard.', 'success');
    } catch {
      try {
        fallbackCopy(text);
        showToast('Analysis copied to the clipboard.', 'success');
      } catch {
        showToast('Copying was blocked by your browser. Please select the text manually.', 'error');
      }
    }
  }

  function fallbackCopy(text) {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.top = '-1000px';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    textarea.remove();
    if (!ok) throw new Error('Copy command failed');
  }

  function buildPlainText(analysis) {
    const sections = [];
    const push = (label, value) => {
      if (typeof value === 'string' && value.trim()) {
        sections.push(`${label}\n${value.trim()}`);
      }
    };

    sections.push('FIXLY AI — Analysis');
    if (analysis.title) sections.push(analysis.title.trim());

    push('WHAT I FOUND', analysis.summary);
    push('THE PROBLEM', analysis.problem);
    push('WHY THIS HAPPENS', analysis.why);

    if (Array.isArray(analysis.steps) && analysis.steps.length) {
      const steps = analysis.steps
        .map((step, index) => `${index + 1}. ${String(step).trim()}`)
        .join('\n');
      sections.push(`WHAT YOU SHOULD DO\n${steps}`);
    }

    push('QUICK FIX', analysis.quickFix);
    push('IMPORTANT', analysis.warning);

    if (analysis.confidence && analysis.confidence.level) {
      const level = analysis.confidence.level;
      const reason = analysis.confidence.reason ? ` — ${analysis.confidence.reason}` : '';
      sections.push(`CONFIDENCE\n${level.charAt(0).toUpperCase()}${level.slice(1)}${reason}`);
    }

    if (Array.isArray(analysis.followUp) && analysis.followUp.length) {
      sections.push(`HELPFUL NEXT INFORMATION\n${analysis.followUp.map((item) => `- ${item}`).join('\n')}`);
    }

    sections.push('Generated by FIXLY AI. Verify important details.');
    return sections.join('\n\n');
  }

  /* ------------------------------------------------------------------------
     Toasts and scrolling
     ------------------------------------------------------------------------ */

  function showToast(message, type = 'info') {
    if (!els.toastRegion || !message) return;

    while (els.toastRegion.children.length >= 3) {
      els.toastRegion.firstElementChild.remove();
    }

    const toast = document.createElement('div');
    toast.className = `toast toast--${type}`;

    const icon = document.createElement('span');
    icon.className = 'toast-icon';
    icon.innerHTML = type === 'error' ? ICONS.error : type === 'success' ? ICONS.check : ICONS.eye;

    const text = document.createElement('span');
    text.textContent = message;

    toast.append(icon, text);
    els.toastRegion.appendChild(toast);

    window.setTimeout(() => {
      toast.classList.add('is-leaving');
      window.setTimeout(() => toast.remove(), 260);
    }, 4200);
  }

  function scrollToAnalyzer() {
    const target = document.getElementById('analyzer');
    if (!target) return;
    target.scrollIntoView({ behavior: reduceMotion() ? 'auto' : 'smooth', block: 'start' });
  }
})();
