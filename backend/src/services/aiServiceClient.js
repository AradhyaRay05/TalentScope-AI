/**
 * Client for TalentScope's Python FastAPI AI Microservice (ai-service).
 * Uses Node.js built-in fetch, FormData, and Blob (Node 18+/24+).
 */

const { ensureAiServiceReady, isManagedAiEnabled } = require('./aiServiceManager');

const DEFAULT_AI_TIMEOUT_MS = 120000;

const getAiServiceBaseUrl = () =>
  (process.env.AI_SERVICE_URL || 'http://127.0.0.1:8000').replace(/\/+$/, '');

class AiServiceError extends Error {
  constructor(message, { status = 500, code = 'AI_SERVICE_ERROR', failedStep = 'ai_inference' } = {}) {
    super(message);
    this.name = 'AiServiceError';
    this.status = status;
    this.code = code;
    this.failedStep = failedStep;
  }
}

const AI_MODEL_CATALOG = {
  pushup_track: {
    name: 'Push-Up Track AI',
    sport: 'Strength & Conditioning',
    hasSampleVideo: true,
    samples: ['default'],
  },
  sprint_100m: {
    name: '100m Sprint Biomechanics AI',
    sport: 'Athletics (100m Sprint)',
    hasSampleVideo: true,
    samples: ['elite', 'amateur'],
  },
  running_800m: {
    name: '800m Middle-Distance Running AI',
    sport: 'Athletics (800m Run)',
    hasSampleVideo: false,
    samples: [],
  },
  shotput: {
    name: 'Shotput Technique & Risk AI',
    sport: 'Athletics (Shot Put)',
    hasSampleVideo: false,
    samples: [],
  },
};

const getAiServiceHealth = async () => {
  const baseUrl = getAiServiceBaseUrl();
  const fetchHealth = async (timeoutMs) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(`${baseUrl}/health`, { signal: controller.signal });
      const data = await res.json();
      return { reachable: res.ok, ...data };
    } finally {
      clearTimeout(timer);
    }
  };

  try {
    return await fetchHealth(2500);
  } catch (err) {
    if (isManagedAiEnabled()) {
      const ready = await ensureAiServiceReady(10000);
      if (ready) {
        try {
          return await fetchHealth(2500);
        } catch {}
      }
    }
    return {
      reachable: false,
      status: 'offline',
      error: err.message,
      models: AI_MODEL_CATALOG,
    };
  }
};

const analyzeVideoWithAiService = async ({
  testType,
  videoBuffer = null,
  videoBase64 = null,
  fileName = 'assessment.mp4',
  mimeType = 'video/mp4',
  useSample = false,
  sampleVariant = 'default',
}) => {
  const baseUrl = getAiServiceBaseUrl();
  const form = new FormData();
  form.append('test_type', String(testType || 'pushup_track'));

  let resolvedBuffer = videoBuffer;
  if (!resolvedBuffer && typeof videoBase64 === 'string' && videoBase64.trim()) {
    const cleaned = videoBase64.replace(/^data:[^;]+;base64,/, '').trim();
    resolvedBuffer = Buffer.from(cleaned, 'base64');
  }

  if (resolvedBuffer && resolvedBuffer.length > 0) {
    const blob = new Blob([resolvedBuffer], { type: mimeType || 'video/mp4' });
    form.append('video', blob, fileName || 'assessment.mp4');
  } else if (useSample) {
    form.append('use_sample', 'true');
    form.append('sample_variant', String(sampleVariant || 'default'));
  } else {
    throw new AiServiceError('No video buffer/file provided and useSample is false.', {
      status: 400,
      code: 'VIDEO_REQUIRED',
      failedStep: 'video_upload',
    });
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), DEFAULT_AI_TIMEOUT_MS);

  let response;
  try {
    await ensureAiServiceReady();
    response = await fetch(`${baseUrl}/analyze`, {
      method: 'POST',
      body: form,
      signal: controller.signal,
    });
  } catch (err) {
    if (err.name === 'AbortError') {
      throw new AiServiceError('AI video analysis timed out.', {
        status: 504,
        code: 'AI_TIMEOUT',
        failedStep: 'pose_estimation_mediapipe',
      });
    }
    throw new AiServiceError(
      `AI service unreachable at ${baseUrl}. Ensure FastAPI ai-service is running (${err.message}).`,
      {
        status: 503,
        code: 'AI_SERVICE_UNAVAILABLE',
        failedStep: 'ai_service_connection',
      }
    );
  } finally {
    clearTimeout(timer);
  }

  let body = null;
  try {
    body = await response.json();
  } catch {
    body = null;
  }

  if (!response.ok || !body?.success) {
    const detail = body?.detail && typeof body.detail === 'object' ? body.detail : body;
    const code = detail?.code || `AI_HTTP_${response.status}`;
    const msg = detail?.message || (typeof body?.detail === 'string' ? body.detail : `AI service failed (${response.status})`);
    throw new AiServiceError(msg, {
      status: response.status >= 400 ? response.status : 500,
      code,
      failedStep: response.status === 422 ? 'pose_estimation_mediapipe' : 'ai_inference',
    });
  }

  return body.data;
};

const analyzeKeypointsWithAiService = async (payload) => {
  const baseUrl = getAiServiceBaseUrl();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 1200);
  try {
    const res = await fetch(`${baseUrl}/analyze-keypoints`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const json = await res.json();
    return json?.data || null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
};

const analyzeLiveFrameWithAiService = async ({ imageBuffer, testType = 'pushup_track' }) => {
  const baseUrl = getAiServiceBaseUrl();
  const form = new FormData();
  form.append('test_type', String(testType || 'pushup_track'));
  form.append('image', new Blob([imageBuffer], { type: 'image/jpeg' }), 'frame.jpg');

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4500);
  try {
    await ensureAiServiceReady(4000);
    const res = await fetch(`${baseUrl}/analyze-frame`, {
      method: 'POST',
      body: form,
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const json = await res.json();
    return json?.data || null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
};

module.exports = {
  AI_MODEL_CATALOG,
  AiServiceError,
  getAiServiceBaseUrl,
  getAiServiceHealth,
  analyzeVideoWithAiService,
  analyzeKeypointsWithAiService,
  analyzeLiveFrameWithAiService,
};
