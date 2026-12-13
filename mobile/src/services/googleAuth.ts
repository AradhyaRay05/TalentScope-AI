import { Platform } from 'react-native';

declare global {
  interface Window {
    google?: any;
  }
}

const GOOGLE_GSI_SCRIPT = 'https://accounts.google.com/gsi/client';

let gsiScriptPromise: Promise<void> | null = null;

function loadGoogleGsiScript(): Promise<void> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return Promise.reject(new Error('Google Sign-In requires a browser environment.'));
  }
  if (window.google?.accounts?.oauth2) {
    return Promise.resolve();
  }
  if (gsiScriptPromise) return gsiScriptPromise;

  gsiScriptPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector(`script[src="${GOOGLE_GSI_SCRIPT}"]`) as HTMLScriptElement | null;
    if (existing) {
      if (window.google?.accounts?.oauth2) {
        resolve();
        return;
      }
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener('error', () => reject(new Error('Failed to load Google Sign-In script.')), { once: true });
      return;
    }

    const script = document.createElement('script');
    script.src = GOOGLE_GSI_SCRIPT;
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => {
      gsiScriptPromise = null;
      reject(new Error('Unable to load Google Sign-In. Check your internet connection.'));
    };
    document.head.appendChild(script);
  });

  return gsiScriptPromise;
}

export function getGoogleClientId(): string {
  return String(process.env.EXPO_PUBLIC_GOOGLE_CLIENT_ID || '').trim();
}

/**
 * Triggers Google's OAuth 2.0 popup on web and resolves with an accessToken
 * to verify on the TalentScope backend (`POST /api/auth/google`).
 */
export async function requestGoogleAccessToken(): Promise<string> {
  const clientId = getGoogleClientId();
  if (!clientId) {
    throw new Error(
      'Google Sign-In is not configured yet. Set EXPO_PUBLIC_GOOGLE_CLIENT_ID in mobile/.env (and GOOGLE_CLIENT_ID in backend/.env), then restart Expo.'
    );
  }

  if (Platform.OS !== 'web') {
    throw new Error(
      'Google Sign-In popup is currently supported on Web. On mobile devices, please sign in with your phone/email and password.'
    );
  }

  await loadGoogleGsiScript();

  if (!window.google?.accounts?.oauth2?.initTokenClient) {
    throw new Error('Google Sign-In SDK did not initialize properly.');
  }

  return await new Promise<string>((resolve, reject) => {
    let settled = false;
    const tokenClient = window.google.accounts.oauth2.initTokenClient({
      client_id: clientId,
      scope: 'openid email profile',
      callback: (resp: any) => {
        if (settled) return;
        settled = true;
        if (resp?.error) {
          reject(new Error(resp.error_description || 'Google Sign-In was cancelled or failed.'));
          return;
        }
        if (!resp?.access_token) {
          reject(new Error('Google did not return an access token.'));
          return;
        }
        resolve(resp.access_token);
      },
      error_callback: (err: any) => {
        if (settled) return;
        settled = true;
        const msg =
          err?.type === 'popup_closed'
            ? 'Google Sign-In popup was closed before completing.'
            : err?.type === 'popup_failed_to_open'
              ? 'Popup blocked by browser. Please allow popups for this site and try again.'
              : err?.message || 'Google Sign-In could not be completed.';
        reject(new Error(msg));
      }
    });

    tokenClient.requestAccessToken({ prompt: 'select_account' });
  });
}
