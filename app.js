const STORAGE_KEY = 'draw_tool_config';
const SESSION_KEY = 'draw_tool_api_key';
const REQUEST_TIMEOUT_MS = 10 * 60 * 1000;

const defaultConfig = {
  baseUrl: 'https://api.sisyphusx.com/v1',
  model: 'gpt-5.4',
  size: '1024x1024',
  sizeMode: 'ratio',
  resolution: '1024',
  ratio: '1:1',
  customWidth: '1024',
  customHeight: '1024',
  quality: 'auto',
  prompt: '',
};

const MIN_CUSTOM_SIZE = 256;
const MAX_CUSTOM_SIZE = 4096;
const MAX_REFERENCE_BYTES = 8 * 1024 * 1024;

const statusLabels = {
  'response.created': '已创建任务',
  'response.in_progress': '生成中',
  'response.output_item.added': '准备图片',
  'response.output_item.done': '图片完成',
  'response.completed': '生成完成',
  'response.failed': '生成失败',
  '收到图片预览': '收到预览',
  '收到图片结果': '收到图片',
  '收到完整结果': '生成完成',
  '已连接流式响应': '已连接',
  '等待完整响应': '等待响应',
  '等待网关响应': '等待网关',
};

const els = {
  endpointText: document.getElementById('endpointText'),
  endpointPreview: document.getElementById('endpointPreview'),
  settingsButton: document.getElementById('settingsButton'),
  settingsPanel: document.getElementById('settingsPanel'),
  closeSettingsButton: document.getElementById('closeSettingsButton'),
  baseUrlInput: document.getElementById('baseUrlInput'),
  apiKeyInput: document.getElementById('apiKeyInput'),
  clearKeyButton: document.getElementById('clearKeyButton'),
  modelInput: document.getElementById('modelInput'),
  statusPill: document.getElementById('statusPill'),
  statusText: document.getElementById('statusText'),
  sizeButton: document.getElementById('sizeButton'),
  sizeButtonText: document.getElementById('sizeButtonText'),
  sizeModal: document.getElementById('sizeModal'),
  closeSizeButton: document.getElementById('closeSizeButton'),
  cancelSizeButton: document.getElementById('cancelSizeButton'),
  applySizeButton: document.getElementById('applySizeButton'),
  currentSizeText: document.getElementById('currentSizeText'),
  draftSizeText: document.getElementById('draftSizeText'),
  customWidthInput: document.getElementById('customWidthInput'),
  customHeightInput: document.getElementById('customHeightInput'),
  qualitySelect: document.getElementById('qualitySelect'),
  attachButton: document.getElementById('attachButton'),
  referenceFileInput: document.getElementById('referenceFileInput'),
  referenceStrip: document.getElementById('referenceStrip'),
  referenceImage: document.getElementById('referenceImage'),
  referenceName: document.getElementById('referenceName'),
  referenceInfo: document.getElementById('referenceInfo'),
  removeReferenceButton: document.getElementById('removeReferenceButton'),
  promptInput: document.getElementById('promptInput'),
  generateButton: document.getElementById('generateButton'),
  cancelButton: document.getElementById('cancelButton'),
  downloadButton: document.getElementById('downloadButton'),
  errorBanner: document.getElementById('errorBanner'),
  emptyState: document.getElementById('emptyState'),
  loadingState: document.getElementById('loadingState'),
  loadingStatus: document.getElementById('loadingStatus'),
  imageStage: document.getElementById('imageStage'),
  resultImage: document.getElementById('resultImage'),
  presetButtons: Array.from(document.querySelectorAll('.preset-button')),
  sizeModeButtons: Array.from(document.querySelectorAll('[data-size-mode]')),
  sizePanels: Array.from(document.querySelectorAll('[data-size-panel]')),
  resolutionButtons: Array.from(document.querySelectorAll('[data-resolution]')),
  ratioButtons: Array.from(document.querySelectorAll('[data-ratio]')),
};

const safeJsonParse = (value, fallback) => {
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
};

const normalizeBaseUrl = (baseUrl) => baseUrl.trim().replace(/\/+$/, '');

const buildResponsesEndpoint = (baseUrl) => {
  const normalized = normalizeBaseUrl(baseUrl);
  if (!normalized) return '';
  if (normalized.endsWith('/responses')) return normalized;
  return `${normalized}/responses`;
};

const toImageSrc = (value) => {
  const imageData = String(value || '').trim();
  if (!imageData) return '';
  if (imageData.startsWith('data:image/')) return imageData;
  return `data:image/png;base64,${imageData}`;
};

const createImageItem = (value, index, item = {}) => ({
  id:
    item.id ||
    item.item_id ||
    item.call_id ||
    `responses-image-${Date.now()}-${index}`,
  src: toImageSrc(value),
  item,
});

const getResponseImageItems = (data) => {
  const output = Array.isArray(data?.output)
    ? data.output
    : Array.isArray(data?.response?.output)
      ? data.response.output
      : [];
  const items = [];

  output.forEach((item, index) => {
    const result = item?.result || item?.b64_json;
    if (item?.type !== 'image_generation_call' || !result) return;
    items.push(createImageItem(result, index, item));
  });

  return items;
};

const parseSseMessage = (message) => {
  const lines = message.split(/\r?\n/);
  const dataLines = [];
  let eventType = '';

  lines.forEach((line) => {
    if (line.startsWith('event:')) {
      eventType = line.slice(6).trim();
    } else if (line.startsWith('data:')) {
      dataLines.push(line.slice(5).trimStart());
    }
  });

  if (dataLines.length === 0) return null;

  const text = dataLines.join('\n').trim();
  if (!text || text === '[DONE]') return { done: true };

  const data = safeJsonParse(text, { raw: text });
  if (eventType && data && typeof data === 'object' && !data.type) {
    data.type = eventType;
  }
  return { done: false, data };
};

const getStreamErrorMessage = (data) => {
  const error = data?.error || data?.response?.error;
  if (!error) return data?.message || '';
  if (typeof error === 'string') return error;
  return error.message || error.type || '';
};

const formatElapsed = (seconds) => {
  const minutes = Math.floor(seconds / 60);
  const restSeconds = seconds % 60;
  if (minutes === 0) return `${restSeconds}s`;
  return `${minutes}m ${String(restSeconds).padStart(2, '0')}s`;
};

const formatSizeLabel = (size) => (size === 'auto' ? '自动' : size);

const formatStatusLabel = (status) => statusLabels[status] || status;

const clampSize = (value) => {
  const nextValue = Number.parseInt(value, 10);
  if (!Number.isFinite(nextValue)) return 1024;
  return Math.min(MAX_CUSTOM_SIZE, Math.max(MIN_CUSTOM_SIZE, nextValue));
};

const parseRatio = (ratio) => {
  const [width, height] = String(ratio || '1:1')
    .split(':')
    .map((value) => Number.parseInt(value, 10));
  if (!width || !height) return [1, 1];
  return [width, height];
};

const computeRatioSize = (resolution, ratio) => {
  const base = clampSize(resolution);
  const [ratioWidth, ratioHeight] = parseRatio(ratio);
  if (ratioWidth >= ratioHeight) {
    return `${base}x${Math.round((base * ratioHeight) / ratioWidth)}`;
  }
  return `${Math.round((base * ratioWidth) / ratioHeight)}x${base}`;
};

const parseDimensions = (size) => {
  const match = String(size || '').match(/^(\d+)x(\d+)$/);
  if (!match) return { width: 1024, height: 1024 };
  return {
    width: clampSize(match[1]),
    height: clampSize(match[2]),
  };
};

const formatBytes = (bytes) => {
  if (!bytes) return '0 B';
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

const readFileAsDataUrl = (file) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(reader.error || new Error('图片读取失败'));
    reader.readAsDataURL(file);
  });

let config = {
  ...defaultConfig,
  ...safeJsonParse(localStorage.getItem(STORAGE_KEY), {}),
};
let apiKey = sessionStorage.getItem(SESSION_KEY) || '';
let abortController = null;
let elapsedTimer = null;
let elapsedSeconds = 0;
let currentImage = null;
let referenceImage = null;
let sizeDraft = {
  mode: config.sizeMode || (config.size === 'auto' ? 'auto' : 'ratio'),
  resolution: config.resolution || '1024',
  ratio: config.ratio || '1:1',
  customWidth: config.customWidth || parseDimensions(config.size).width,
  customHeight: config.customHeight || parseDimensions(config.size).height,
};

const getEndpoint = () => buildResponsesEndpoint(config.baseUrl);

const saveConfig = () => {
  localStorage.setItem(
    STORAGE_KEY,
    JSON.stringify({
      baseUrl: config.baseUrl,
      model: config.model,
      size: config.size,
      sizeMode: config.sizeMode,
      resolution: config.resolution,
      ratio: config.ratio,
      customWidth: config.customWidth,
      customHeight: config.customHeight,
      quality: config.quality,
      prompt: config.prompt,
    }),
  );
};

const setStatus = (message, type = 'ready') => {
  els.statusText.textContent = message;
  els.statusPill.classList.toggle('busy', type === 'busy');
  els.statusPill.classList.toggle('error', type === 'error');
};

const setError = (message) => {
  els.errorBanner.textContent = message || '';
  els.errorBanner.classList.toggle('hidden', !message);
  if (message) {
    setStatus('生成失败', 'error');
  }
};

const setLoading = (loading) => {
  els.generateButton.classList.toggle('hidden', loading);
  els.cancelButton.classList.toggle('hidden', !loading);
  els.loadingState.classList.toggle('hidden', !loading);
  els.emptyState.classList.toggle('hidden', loading || Boolean(currentImage));
  els.generateButton.disabled = loading;
  if (loading) {
    setStatus('生成中', 'busy');
  } else if (!els.errorBanner.textContent) {
    setStatus(currentImage ? '已完成' : '就绪');
  }
};

const setLoadingStatus = (status) => {
  const label = formatStatusLabel(status || '等待流式响应');
  els.loadingStatus.textContent = `${label} · ${formatElapsed(elapsedSeconds)}`;
  setStatus(label, 'busy');
};

const setImage = (image) => {
  currentImage = image || null;
  els.resultImage.src = currentImage?.src || '';
  els.imageStage.classList.toggle('hidden', !currentImage);
  els.emptyState.classList.toggle('hidden', Boolean(currentImage));
  if (currentImage) {
    els.loadingState.classList.add('hidden');
    setStatus('已收到图片');
  }
  els.downloadButton.classList.toggle('hidden', !currentImage);
};

const setReferenceImage = (image) => {
  referenceImage = image;
  els.referenceStrip.classList.toggle('hidden', !referenceImage);

  if (!referenceImage) {
    els.referenceImage.removeAttribute('src');
    els.referenceName.textContent = '参考图片';
    els.referenceInfo.textContent = '已添加';
    els.referenceFileInput.value = '';
    return;
  }

  els.referenceImage.src = referenceImage.src;
  els.referenceName.textContent = referenceImage.name;
  els.referenceInfo.textContent = `${referenceImage.type || 'image'} · ${formatBytes(
    referenceImage.size,
  )}`;
};

const updateEndpointLabels = () => {
  const endpoint = getEndpoint();
  els.endpointText.textContent = endpoint || '未配置请求地址';
  els.endpointPreview.textContent = endpoint || '-';
};

const syncPresetButtons = () => {
  els.presetButtons.forEach((button) => {
    button.classList.toggle('active', button.dataset.model === config.model);
  });
};

const getDraftSize = () => {
  if (sizeDraft.mode === 'auto') return 'auto';
  if (sizeDraft.mode === 'custom') {
    return `${clampSize(sizeDraft.customWidth)}x${clampSize(sizeDraft.customHeight)}`;
  }
  return computeRatioSize(sizeDraft.resolution, sizeDraft.ratio);
};

const updateSizeLabels = () => {
  const sizeLabel = formatSizeLabel(config.size);
  els.sizeButtonText.textContent = sizeLabel;
  els.currentSizeText.textContent = sizeLabel;
  els.draftSizeText.textContent = formatSizeLabel(getDraftSize());
};

const syncSizeModal = () => {
  els.sizeModeButtons.forEach((button) => {
    button.classList.toggle('active', button.dataset.sizeMode === sizeDraft.mode);
  });

  els.sizePanels.forEach((panel) => {
    panel.classList.toggle(
      'hidden',
      panel.dataset.sizePanel !== sizeDraft.mode,
    );
  });

  els.resolutionButtons.forEach((button) => {
    button.classList.toggle(
      'active',
      button.dataset.resolution === String(sizeDraft.resolution),
    );
  });

  els.ratioButtons.forEach((button) => {
    button.classList.toggle('active', button.dataset.ratio === sizeDraft.ratio);
  });

  els.customWidthInput.value = clampSize(sizeDraft.customWidth);
  els.customHeightInput.value = clampSize(sizeDraft.customHeight);
  updateSizeLabels();
};

const openSizeModal = () => {
  const { width, height } = parseDimensions(config.size);
  sizeDraft = {
    mode: config.sizeMode || (config.size === 'auto' ? 'auto' : 'ratio'),
    resolution: config.resolution || '1024',
    ratio: config.ratio || '1:1',
    customWidth: config.customWidth || width,
    customHeight: config.customHeight || height,
  };
  syncSizeModal();
  els.sizeModal.classList.remove('hidden');
};

const closeSizeModal = () => {
  els.sizeModal.classList.add('hidden');
};

const applySizeDraft = () => {
  const nextSize = getDraftSize();
  config = {
    ...config,
    size: nextSize,
    sizeMode: sizeDraft.mode,
    resolution: String(sizeDraft.resolution),
    ratio: sizeDraft.ratio,
    customWidth: String(clampSize(sizeDraft.customWidth)),
    customHeight: String(clampSize(sizeDraft.customHeight)),
  };
  saveConfig();
  updateSizeLabels();
  closeSizeModal();
};

const renderConfig = () => {
  els.baseUrlInput.value = config.baseUrl;
  els.apiKeyInput.value = apiKey;
  els.modelInput.value = config.model;
  els.qualitySelect.value = config.quality;
  els.promptInput.value = config.prompt;
  updateEndpointLabels();
  updateSizeLabels();
  syncPresetButtons();
};

const updateConfig = (key, value) => {
  config = { ...config, [key]: value };
  saveConfig();
  updateEndpointLabels();
  syncPresetButtons();
};

const buildPayload = () => {
  const imageTool = {
    type: 'image_generation',
    size: config.size,
    action: 'generate',
  };

  if (config.quality && config.quality !== 'auto') {
    imageTool.quality = config.quality;
  }

  const content = [
    {
      type: 'input_text',
      text: config.prompt.trim(),
    },
  ];

  if (referenceImage?.src) {
    content.push({
      type: 'input_image',
      image_url: referenceImage.src,
    });
  }

  return {
    model: config.model.trim(),
    input: [
      {
        role: 'user',
        content,
      },
    ],
    tools: [imageTool],
    stream: true,
    store: false,
  };
};

const validate = () => {
  if (!config.baseUrl.trim()) return '请填写 Base URL';
  if (!apiKey.trim()) return '请填写 API Key';
  if (!config.model.trim()) return '请填写模型名';
  if (!config.prompt.trim()) return '请填写提示词';
  return '';
};

const handleReferenceFile = async (file) => {
  if (!file) return;

  if (!file.type.startsWith('image/')) {
    setError('请选择图片文件');
    return;
  }

  if (file.size > MAX_REFERENCE_BYTES) {
    setError('参考图片不能超过 8 MB');
    return;
  }

  try {
    const src = await readFileAsDataUrl(file);
    setError('');
    setReferenceImage({
      src,
      name: file.name || '参考图片',
      size: file.size,
      type: file.type,
    });
    setStatus('已添加参考图');
  } catch (err) {
    setError(err?.message || '图片读取失败');
  }
};

const readResponsesStream = async (response, { onImages, onStatus }) => {
  if (!response.body) {
    throw new Error('当前浏览器不支持读取流式响应');
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  const events = [];
  let buffer = '';
  let completedResponse = null;
  let latestImages = [];

  const handlePayload = (payload) => {
    if (!payload || payload.done) return;

    const data = payload.data;
    if (!data || typeof data !== 'object') return;

    events.push(data);

    const eventType = data.type || '';
    if (eventType) onStatus(eventType);

    if (eventType === 'error' || eventType === 'response.error') {
      throw new Error(getStreamErrorMessage(data) || '流式响应返回错误');
    }

    if (eventType === 'response.failed') {
      throw new Error(getStreamErrorMessage(data) || 'Responses 生成失败');
    }

    if (data.partial_image_b64) {
      latestImages = [
        createImageItem(data.partial_image_b64, 0, {
          ...data,
          id: `${data.item_id || 'partial'}-${data.partial_image_index || 0}`,
        }),
      ];
      onStatus('收到图片预览');
      onImages(latestImages);
    }

    if (data.item?.type === 'image_generation_call' && data.item?.result) {
      latestImages = [createImageItem(data.item.result, 0, data.item)];
      onStatus('收到图片结果');
      onImages(latestImages);
    }

    const completedImages = getResponseImageItems(data.response || data);
    if (completedImages.length > 0) {
      latestImages = completedImages;
      onStatus('收到完整结果');
      onImages(latestImages);
    }

    if (data.response) {
      completedResponse = data.response;
    }
  };

  const flushBuffer = () => {
    const messages = buffer.split(/\r?\n\r?\n/);
    buffer = messages.pop() || '';
    messages.forEach((message) => {
      const payload = parseSseMessage(message);
      handlePayload(payload);
    });
  };

  while (true) {
    const { value, done } = await reader.read();
    if (value) {
      buffer += decoder.decode(value, { stream: !done });
      flushBuffer();
    }
    if (done) {
      buffer += decoder.decode();
      break;
    }
  }

  if (buffer.trim()) {
    const payload = parseSseMessage(buffer);
    handlePayload(payload);
  }

  return {
    events,
    images: latestImages,
    response: completedResponse,
  };
};

const startElapsedTimer = () => {
  elapsedSeconds = 0;
  setLoadingStatus('等待网关响应');
  window.clearInterval(elapsedTimer);
  elapsedTimer = window.setInterval(() => {
    elapsedSeconds += 1;
    setLoadingStatus(els.loadingStatus.dataset.status || '等待流式响应');
  }, 1000);
};

const stopElapsedTimer = () => {
  window.clearInterval(elapsedTimer);
  elapsedTimer = null;
};

const handleGenerate = async () => {
  const validationError = validate();
  if (validationError) {
    setError(validationError);
    if (!apiKey.trim() || !config.baseUrl.trim()) {
      els.settingsPanel.classList.add('open');
    }
    return;
  }

  abortController = new AbortController();
  setError('');
  setImage(null);
  setLoading(true);
  startElapsedTimer();

  let didTimeout = false;
  const timeoutId = window.setTimeout(() => {
    didTimeout = true;
    abortController.abort();
  }, REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch(getEndpoint(), {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey.trim()}`,
        Accept: 'text/event-stream',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(buildPayload()),
      signal: abortController.signal,
    });

    if (!response.ok) {
      const text = await response.text();
      const data = text ? safeJsonParse(text, { raw: text }) : {};
      const message =
        data?.error?.message || data?.message || text || `请求失败 (${response.status})`;
      throw new Error(message);
    }

    const contentType = response.headers.get('content-type') || '';
    let nextImages = [];

    if (contentType.includes('text/event-stream')) {
      els.loadingStatus.dataset.status = '已连接流式响应';
      setLoadingStatus('已连接流式响应');
      const streamResult = await readResponsesStream(response, {
        onImages: (images) => setImage(images[0]),
        onStatus: (status) => {
          els.loadingStatus.dataset.status = status;
          setLoadingStatus(status);
        },
      });
      nextImages = streamResult.images;
    } else {
      els.loadingStatus.dataset.status = '等待完整响应';
      setLoadingStatus('等待完整响应');
      const text = await response.text();
      const data = text ? safeJsonParse(text, { raw: text }) : {};
      nextImages = getResponseImageItems(data);
    }

    if (nextImages.length === 0) {
      throw new Error('响应中没有 image_generation_call 图片结果');
    }

    setImage(nextImages[0]);
  } catch (err) {
    if (err?.name === 'AbortError') {
      setError(didTimeout ? '请求超时，图片生成超过 10 分钟未完成' : '请求已取消');
    } else if (err instanceof TypeError) {
      setError('请求失败，可能是 Base URL 不可访问或浏览器跨域限制。请确认中转站已允许 CORS。');
    } else {
      setError(err?.message || '请求失败');
    }
  } finally {
    window.clearTimeout(timeoutId);
    stopElapsedTimer();
    setLoading(false);
    abortController = null;
    delete els.loadingStatus.dataset.status;
  }
};

const handleCancel = () => {
  abortController?.abort();
};

const downloadImage = () => {
  if (!currentImage) return;
  const link = document.createElement('a');
  link.href = currentImage.src;
  link.download = `responses-image-${Date.now()}.png`;
  link.rel = 'noreferrer';
  link.target = '_blank';
  document.body.appendChild(link);
  link.click();
  link.remove();
};

els.settingsButton.addEventListener('click', () => {
  els.settingsPanel.classList.toggle('open');
});

els.closeSettingsButton.addEventListener('click', () => {
  els.settingsPanel.classList.remove('open');
});

els.baseUrlInput.addEventListener('input', (event) => {
  updateConfig('baseUrl', event.target.value);
});

els.apiKeyInput.addEventListener('input', (event) => {
  apiKey = event.target.value;
  if (apiKey) {
    sessionStorage.setItem(SESSION_KEY, apiKey);
  } else {
    sessionStorage.removeItem(SESSION_KEY);
  }
});

els.clearKeyButton.addEventListener('click', () => {
  apiKey = '';
  sessionStorage.removeItem(SESSION_KEY);
  els.apiKeyInput.value = '';
});

els.modelInput.addEventListener('input', (event) => {
  updateConfig('model', event.target.value);
});

els.qualitySelect.addEventListener('change', (event) => {
  updateConfig('quality', event.target.value);
});

els.attachButton.addEventListener('click', () => {
  els.referenceFileInput.click();
});

els.referenceFileInput.addEventListener('change', (event) => {
  handleReferenceFile(event.target.files?.[0]);
});

els.removeReferenceButton.addEventListener('click', () => {
  setReferenceImage(null);
  setStatus('已移除参考图');
});

els.promptInput.addEventListener('input', (event) => {
  updateConfig('prompt', event.target.value);
});

els.promptInput.addEventListener('keydown', (event) => {
  if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
    event.preventDefault();
    handleGenerate();
  }
});

els.presetButtons.forEach((button) => {
  button.addEventListener('click', () => {
    updateConfig('model', button.dataset.model);
    els.modelInput.value = button.dataset.model;
  });
});

els.sizeButton.addEventListener('click', openSizeModal);
els.closeSizeButton.addEventListener('click', closeSizeModal);
els.cancelSizeButton.addEventListener('click', closeSizeModal);
els.applySizeButton.addEventListener('click', applySizeDraft);

els.sizeModal.addEventListener('click', (event) => {
  if (event.target === els.sizeModal) {
    closeSizeModal();
  }
});

els.sizeModeButtons.forEach((button) => {
  button.addEventListener('click', () => {
    sizeDraft.mode = button.dataset.sizeMode;
    syncSizeModal();
  });
});

els.resolutionButtons.forEach((button) => {
  button.addEventListener('click', () => {
    sizeDraft.mode = 'ratio';
    sizeDraft.resolution = button.dataset.resolution;
    syncSizeModal();
  });
});

els.ratioButtons.forEach((button) => {
  button.addEventListener('click', () => {
    sizeDraft.mode = 'ratio';
    sizeDraft.ratio = button.dataset.ratio;
    syncSizeModal();
  });
});

els.customWidthInput.addEventListener('input', (event) => {
  sizeDraft.mode = 'custom';
  sizeDraft.customWidth = event.target.value;
  updateSizeLabels();
});

els.customHeightInput.addEventListener('input', (event) => {
  sizeDraft.mode = 'custom';
  sizeDraft.customHeight = event.target.value;
  updateSizeLabels();
});

window.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && !els.sizeModal.classList.contains('hidden')) {
    closeSizeModal();
  }
});

els.generateButton.addEventListener('click', handleGenerate);
els.cancelButton.addEventListener('click', handleCancel);
els.downloadButton.addEventListener('click', downloadImage);

renderConfig();
if (!apiKey) {
  els.settingsPanel.classList.add('open');
}
