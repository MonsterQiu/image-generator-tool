const STORAGE_KEY = 'draw_tool_config';
const SESSION_KEY = 'draw_tool_api_key';
const REQUEST_TIMEOUT_MS = 10 * 60 * 1000;

const defaultConfig = {
  baseUrl: 'https://api.sisyphusx.com/v1',
  model: 'gpt-5.4',
  size: '1024x1024',
  quality: 'auto',
  prompt: '',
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
  sizeSelect: document.getElementById('sizeSelect'),
  qualitySelect: document.getElementById('qualitySelect'),
  promptInput: document.getElementById('promptInput'),
  generateButton: document.getElementById('generateButton'),
  cancelButton: document.getElementById('cancelButton'),
  copyDebugButton: document.getElementById('copyDebugButton'),
  downloadButton: document.getElementById('downloadButton'),
  errorBanner: document.getElementById('errorBanner'),
  emptyState: document.getElementById('emptyState'),
  loadingState: document.getElementById('loadingState'),
  loadingStatus: document.getElementById('loadingStatus'),
  imageStage: document.getElementById('imageStage'),
  resultImage: document.getElementById('resultImage'),
  presetButtons: Array.from(document.querySelectorAll('.preset-button')),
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

let config = {
  ...defaultConfig,
  ...safeJsonParse(localStorage.getItem(STORAGE_KEY), {}),
};
let apiKey = sessionStorage.getItem(SESSION_KEY) || '';
let abortController = null;
let elapsedTimer = null;
let elapsedSeconds = 0;
let rawResponse = null;
let currentImage = null;

const getEndpoint = () => buildResponsesEndpoint(config.baseUrl);

const saveConfig = () => {
  localStorage.setItem(
    STORAGE_KEY,
    JSON.stringify({
      baseUrl: config.baseUrl,
      model: config.model,
      size: config.size,
      quality: config.quality,
      prompt: config.prompt,
    }),
  );
};

const setError = (message) => {
  els.errorBanner.textContent = message || '';
  els.errorBanner.classList.toggle('hidden', !message);
};

const setLoading = (loading) => {
  els.generateButton.classList.toggle('hidden', loading);
  els.cancelButton.classList.toggle('hidden', !loading);
  els.loadingState.classList.toggle('hidden', !loading);
  els.emptyState.classList.toggle('hidden', loading || Boolean(currentImage));
  els.generateButton.disabled = loading;
};

const setLoadingStatus = (status) => {
  els.loadingStatus.textContent = `${status || '等待流式响应'} · ${formatElapsed(
    elapsedSeconds,
  )}`;
};

const setImage = (image) => {
  currentImage = image || null;
  els.resultImage.src = currentImage?.src || '';
  els.imageStage.classList.toggle('hidden', !currentImage);
  els.emptyState.classList.toggle('hidden', Boolean(currentImage));
  if (currentImage) {
    els.loadingState.classList.add('hidden');
  }
  els.downloadButton.classList.toggle('hidden', !currentImage);
};

const setRawResponse = (value) => {
  rawResponse = value;
  els.copyDebugButton.classList.toggle('hidden', !rawResponse);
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

const renderConfig = () => {
  els.baseUrlInput.value = config.baseUrl;
  els.apiKeyInput.value = apiKey;
  els.modelInput.value = config.model;
  els.sizeSelect.value = config.size;
  els.qualitySelect.value = config.quality;
  els.promptInput.value = config.prompt;
  updateEndpointLabels();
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

  return {
    model: config.model.trim(),
    input: [
      {
        role: 'user',
        content: [
          {
            type: 'input_text',
            text: config.prompt.trim(),
          },
        ],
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
  setRawResponse(null);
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
    let nextRawResponse = null;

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
      nextRawResponse =
        streamResult.response || { stream_events: streamResult.events };
    } else {
      els.loadingStatus.dataset.status = '等待完整响应';
      setLoadingStatus('等待完整响应');
      const text = await response.text();
      const data = text ? safeJsonParse(text, { raw: text }) : {};
      nextImages = getResponseImageItems(data);
      nextRawResponse = data;
    }

    if (nextImages.length === 0) {
      throw new Error('响应中没有 image_generation_call 图片结果');
    }

    setImage(nextImages[0]);
    setRawResponse(nextRawResponse);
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

const copyDebugInfo = async () => {
  if (!rawResponse) return;
  await navigator.clipboard.writeText(JSON.stringify(rawResponse, null, 2));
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

els.sizeSelect.addEventListener('change', (event) => {
  updateConfig('size', event.target.value);
});

els.qualitySelect.addEventListener('change', (event) => {
  updateConfig('quality', event.target.value);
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

els.generateButton.addEventListener('click', handleGenerate);
els.cancelButton.addEventListener('click', handleCancel);
els.downloadButton.addEventListener('click', downloadImage);
els.copyDebugButton.addEventListener('click', copyDebugInfo);

renderConfig();
if (!apiKey) {
  els.settingsPanel.classList.add('open');
}
