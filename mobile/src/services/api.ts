import Constants from 'expo-constants';
import { Platform } from 'react-native';

const DEV_API_PORT = 5000;

const resolveDevApiUrl = (): string => {
  const hostUri = (Constants as any).expoConfig?.hostUri || (Constants as any).debuggerHost;
  if (hostUri) {
    const host = String(hostUri).split(':')[0];
    if (host && host !== 'localhost' && host !== '127.0.0.1') {
      return `http://${host}:${DEV_API_PORT}/api`;
    }
  }
  return Platform.OS === 'android'
    ? `http://10.0.2.2:${DEV_API_PORT}/api`
    : `http://localhost:${DEV_API_PORT}/api`;
};

export const API_BASE_URL: string =
  process.env.EXPO_PUBLIC_API_URL ||
  (__DEV__ ? resolveDevApiUrl() : 'https://api.talentscope.app/api');

let authToken: string | null = null;

export const setAuthToken = (token: string | null) => {
  authToken = token;
};

export const getAuthToken = () => authToken;

const apiRequest = async (
  endpoint: string,
  method: string = 'GET',
  body: any = null,
  opts: { timeoutMs?: number } = {}
) => {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json'
  };

  if (authToken) {
    headers['Authorization'] = `Bearer ${authToken}`;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? 20000);

  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}${endpoint}`, {
      method,
      headers,
      body: body ? JSON.stringify(body) : null,
      signal: controller.signal
    });
  } catch (e: any) {
    if (e?.name === 'AbortError') {
      throw new Error('Network request timed out');
    }
    throw e;
  } finally {
    clearTimeout(timer);
  }

  let data: any = null;
  try {
    data = await response.json();
  } catch {
    throw new Error('Malformed response: server returned non-JSON payload');
  }

  if (!response.ok) {
    const detailed =
      Array.isArray(data?.errors) && data.errors.length > 0
        ? data.errors.join(' • ')
        : data?.message || 'API request failed';
    const err: any = new Error(detailed);
    err.status = response.status;
    throw err;
  }
  return data;
};

// Auth endpoints
export const registerAthlete = async (userData: any) => {
  const res = await apiRequest('/auth/register', 'POST', userData);
  if (res.token) setAuthToken(res.token);
  return res;
};

export const loginUser = async (credentials: { phone?: string; email?: string; password: string }) => {
  const res = await apiRequest('/auth/login', 'POST', credentials);
  if (res.token) setAuthToken(res.token);
  return res;
};

export const googleSignIn = async (payload: { idToken?: string; accessToken?: string }) => {
  const res = await apiRequest('/auth/google', 'POST', payload);
  if (res.token) setAuthToken(res.token);
  return res;
};

export const getProfile = async () => {
  return await apiRequest('/auth/profile', 'GET');
};

// Athlete Dashboard & Progress endpoints (Phase 8)
export const getAthleteDashboard = async () => {
  return await apiRequest('/athletes/dashboard', 'GET');
};

export const getAthleteProgress = async () => {
  return await apiRequest('/athletes/progress', 'GET');
};

export const getAthleteStats = async () => {
  return await apiRequest('/athletes/stats', 'GET');
};

export const updateAthleteProfile = async (updates: any) => {
  return await apiRequest('/athletes/profile', 'PUT', updates);
};

// Assessment Lifecycle endpoints (Phase 7)
export const createAssessment = async (assessmentData: any) => {
  return await apiRequest('/assessments', 'POST', assessmentData);
};

export const getAssessmentById = async (id: string) => {
  return await apiRequest(`/assessments/${id}`, 'GET');
};

export const updateAssessmentStatus = async (id: string, status: string) => {
  return await apiRequest(`/assessments/${id}/status`, 'PATCH', { status });
};

export const saveAssessmentResults = async (id: string, results: any) => {
  return await apiRequest(`/assessments/${id}/results`, 'PUT', results);
};

export const markAssessmentCompleted = async (id: string) => {
  return await apiRequest(`/assessments/${id}/complete`, 'PATCH');
};

export const markAssessmentFailed = async (id: string, errorDetails: any) => {
  return await apiRequest(`/assessments/${id}/fail`, 'PATCH', errorDetails);
};

export const getAssessmentHistory = async (params: { sport?: string; testType?: string } = {}) => {
  const query = new URLSearchParams(params as any).toString();
  const endpoint = query ? `/assessments/history?${query}` : '/assessments/history';
  return await apiRequest(endpoint, 'GET');
};

export const getLatestAssessment = async () => {
  return await apiRequest('/assessments/latest', 'GET');
};

const buildQuery = (params: Record<string, any>) => {
  return Object.entries(params)
    .filter(([, v]) => v !== undefined && v !== null && String(v).trim() !== '')
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
    .join('&');
};

// Coach endpoints
export const getCoaches = async (params: { search?: string; specialty?: string } = {}) => {
  const query = buildQuery(params);
  return await apiRequest(query ? `/coaches?${query}` : '/coaches', 'GET');
};

export const getCoachById = async (id: string) => {
  return await apiRequest(`/coaches/${id}`, 'GET');
};

// Consultation booking endpoints
export const bookConsultation = async (payload: {
  coachId: string;
  assessmentId?: string;
  athleteNotes?: string;
  scheduledDate?: string | null;
}) => {
  return await apiRequest('/consultations', 'POST', payload);
};

export const getMyConsultations = async () => {
  return await apiRequest('/consultations/mine', 'GET');
};

export const getCoachConsultations = async () => {
  return await apiRequest('/coaches/me/consultations', 'GET');
};

// Coach dashboard endpoints
export const getCoachMe = async () => {
  return await apiRequest('/coaches/me', 'GET');
};

export const getCoachDashboard = async () => {
  return await apiRequest('/coaches/me/dashboard', 'GET');
};

export const getMyCoachAthletes = async () => {
  return await apiRequest('/coaches/me/athletes', 'GET');
};

export const getCoachAthleteOverview = async (athleteId: string) => {
  return await apiRequest(`/coaches/me/athletes/${athleteId}/overview`, 'GET');
};

export const getCoachAthleteProgress = async (athleteId: string) => {
  return await apiRequest(`/coaches/me/athletes/${athleteId}/progress`, 'GET');
};

export const getCoachAthleteInjuryRisk = async (athleteId: string) => {
  return await apiRequest(`/coaches/me/athletes/${athleteId}/injury-risk`, 'GET');
};

export const getAiModels = async () => {
  return await apiRequest('/assessments/models', 'GET');
};

export interface AnalyzeAssessmentOptions {
  testType?: string;
  videoFile?: Blob | null;
  videoUri?: string | null;
  fileName?: string;
  mimeType?: string;
  useSample?: boolean;
  sampleVariant?: string;
}

export const analyzeAssessment = async (
  assessmentId: string,
  options: AnalyzeAssessmentOptions = {}
) => {
  const {
    testType,
    videoFile,
    videoUri,
    fileName = 'assessment.mp4',
    mimeType = 'video/mp4',
    useSample = false,
    sampleVariant = 'default'
  } = options;

  let binaryPayload: Blob | null = videoFile || null;
  if (!binaryPayload && videoUri) {
    const uriRes = await fetch(videoUri);
    binaryPayload = await uriRes.blob();
  }

  if (!binaryPayload) {
    return await apiRequest(
      `/assessments/${assessmentId}/analyze`,
      'POST',
      {
        testType,
        useSample: Boolean(useSample),
        sampleVariant
      },
      { timeoutMs: 120000 }
    );
  }

  const headers: Record<string, string> = {
    'Content-Type': mimeType || 'application/octet-stream',
    'X-File-Name': encodeURIComponent(fileName || 'assessment.mp4'),
    'X-Mime-Type': mimeType || 'video/mp4'
  };
  if (testType) headers['X-Test-Type'] = testType;
  if (authToken) headers['Authorization'] = `Bearer ${authToken}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 120000);
  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}/assessments/${assessmentId}/analyze`, {
      method: 'POST',
      headers,
      body: binaryPayload,
      signal: controller.signal
    });
  } catch (e: any) {
    if (e?.name === 'AbortError') {
      throw new Error('AI analysis timed out. Please try a shorter video clip.');
    }
    throw e;
  } finally {
    clearTimeout(timer);
  }

  let data: any = null;
  try {
    data = await response.json();
  } catch {
    throw new Error('Malformed response from AI analysis endpoint');
  }

  if (!response.ok) {
    const err: any = new Error(data?.message || 'AI analysis failed');
    err.status = response.status;
    err.code = data?.code;
    throw err;
  }
  return data;
};

export interface LiveFrameTelemetry {
  poseDetected: boolean;
  fullBodyVisible: boolean;
  anklesVisible: boolean;
  distanceMeters: number | null;
  distanceStatus: 'Good' | 'Too Close' | 'Too Far' | 'Searching';
  distanceBasis: string | null;
  lightingLux: number;
  lightingStatus: 'Optimal' | 'Dim' | 'Low Light';
  poseConfidencePct: number;
  elbowAngle: number | null;
  kneeAngle: number | null;
  spineAngle: number | null;
  width: number;
  height: number;
}

export const analyzeLiveFrame = async (
  imageBlob: Blob,
  testType: string = 'pushup_track'
): Promise<LiveFrameTelemetry | null> => {
  const headers: Record<string, string> = {
    'Content-Type': 'image/jpeg',
    'X-Test-Type': testType
  };
  if (authToken) headers['Authorization'] = `Bearer ${authToken}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4500);
  try {
    const res = await fetch(`${API_BASE_URL}/assessments/live-frame`, {
      method: 'POST',
      headers,
      body: imageBlob,
      signal: controller.signal
    });
    if (res.ok) {
      const json = await res.json();
      return json?.data ?? null;
    }
    if (res.status === 404 && __DEV__) {
      // Fallback directly to local FastAPI port 8000 if older backend process hasn't restarted yet
      const form = new FormData();
      form.append('test_type', testType);
      form.append('image', imageBlob, 'frame.jpg');
      const directUrl = API_BASE_URL.replace(/:\d+\/api$/, ':8000/analyze-frame');
      const dRes = await fetch(directUrl, { method: 'POST', body: form, signal: controller.signal });
      if (dRes.ok) {
        const dJson = await dRes.json();
        return dJson?.data ?? null;
      }
    }
    return null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
};
