import { App as CapacitorApp } from '@capacitor/app';
import { Browser } from '@capacitor/browser';
import { Capacitor } from '@capacitor/core';
import { ref } from 'vue';

export interface AdminProfile {
  userId: string;
  systemAdmin: boolean;
  clubRoles: { clubId: string; clubName: string; role: 'manager' | 'editor' }[];
}

const authUrl = import.meta.env.VITE_OIDC_AUTHORIZE_URL as string | undefined;
const tokenUrl = import.meta.env.VITE_OIDC_TOKEN_URL as string | undefined;
const clientId = import.meta.env.VITE_OIDC_CLIENT_ID as string | undefined;
const audience = import.meta.env.VITE_OIDC_AUDIENCE as string | undefined;
const redirectUri = (import.meta.env.VITE_OIDC_REDIRECT_URI as string | undefined) ??
  (Capacitor.isNativePlatform() ? '' : window.location.origin + '/');
const apiBase = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/$/, '') ?? '';

const PKCE_KEY = 'squadhub2-pkce-txn';
interface LoginTransaction {
  state: string;
  verifier: string;
  expiresAt: number;
}

export const authProfile = ref<AdminProfile | null>(null);
export const authError = ref('');
export const authLoading = ref(false);
let token: string | null = null;
const googleEnabled = ref(false);
const supportsGoogle = !Capacitor.isNativePlatform() &&
  (!apiBase || new URL(apiBase, window.location.origin).origin === window.location.origin);

function requestAuthProfile() {
  return fetch(`${apiBase}/api/v1/me`, {
    headers: { Accept: 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    cache: 'no-store',
  });
}

export async function refreshClubRoles() {
  const current = authProfile.value;
  if (!current) return;
  const response = await requestAuthProfile();
  if (!response.ok) throw new Error('Die Vereinsliste konnte nicht aktualisiert werden.');
  const profile = await response.json() as AdminProfile;
  if (authProfile.value === current) current.clubRoles = profile.clubRoles;
}

export function usesGoogleLogin() { return googleEnabled.value; }

export function getAccessToken() { return token; }
export function isAuthConfigured() {
  return googleEnabled.value || isOidcConfigured();
}

function isOidcConfigured() {
  return Boolean(authUrl && tokenUrl && clientId && redirectUri && audience);
}
function toBase64Url(bytes: Uint8Array) {
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
}
function randomString() {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return toBase64Url(bytes);
}
async function challenge(verifier: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return toBase64Url(new Uint8Array(digest));
}

export async function signIn() {
  if (googleEnabled.value) {
    window.location.assign(`${apiBase}/api/v1/auth/google`);
    return;
  }
  if (!isOidcConfigured()) {
    authError.value = 'OIDC-Anmeldung ist noch nicht konfiguriert.';
    return;
  }
  const state = randomString();
  const verifier = randomString();
  sessionStorage.setItem(PKCE_KEY, JSON.stringify({
    state, verifier, expiresAt: Date.now() + 10 * 60_000,
  } satisfies LoginTransaction));

  const target = new URL(authUrl!);
  target.searchParams.set('response_type', 'code');
  target.searchParams.set('client_id', clientId!);
  target.searchParams.set('redirect_uri', redirectUri);
  target.searchParams.set('scope', 'openid profile email');
  target.searchParams.set('audience', audience!);
  target.searchParams.set('state', state);
  target.searchParams.set('code_challenge_method', 'S256');
  target.searchParams.set('code_challenge', await challenge(verifier));
  if (Capacitor.isNativePlatform()) {
    await Browser.open({ url: target.toString() });
  } else {
    window.location.assign(target.toString());
  }
}

function clearAuth() {
  token = null;
  authProfile.value = null;
  authError.value = '';
}

export async function signOut() {
  if (googleEnabled.value && !token) {
    try {
      const response = await fetch(`${apiBase}/api/v1/auth/logout`, { method: 'POST' });
      if (!response.ok) throw new Error('Logout failed');
    } catch {
      authError.value = 'Die Abmeldung konnte nicht abgeschlossen werden.';
      return;
    }
  }
  clearAuth();
}

export async function handleOidcCallback(rawUrl: string) {
  const incoming = new URL(rawUrl);
  const expected = new URL(redirectUri);
  if (incoming.protocol !== expected.protocol ||
      incoming.host !== expected.host ||
      incoming.pathname !== expected.pathname) return false;

  const code = incoming.searchParams.get('code');
  const state = incoming.searchParams.get('state');
  const authFailure = incoming.searchParams.get('error');
  if (!code && !authFailure) return false;

  if (!Capacitor.isNativePlatform()) {
    window.history.replaceState({}, document.title, window.location.pathname);
  } else {
    await Browser.close();
  }
  authLoading.value = true;
  authError.value = '';
  try {
    const stored = sessionStorage.getItem(PKCE_KEY);
    sessionStorage.removeItem(PKCE_KEY);
    const txn = stored ? JSON.parse(stored) as LoginTransaction : null;
    if (authFailure || !txn || txn.expiresAt < Date.now() || txn.state !== state || !code) {
      throw new Error('Login fehlgeschlagen oder Sitzung abgelaufen.');
    }

    const response = await fetch(tokenUrl!, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        code_verifier: txn.verifier,
        client_id: clientId!,
        redirect_uri: redirectUri,
      }),
    });
    if (!response.ok) throw new Error('Der Identitätsprovider hat den Login abgelehnt.');
    const payload = await response.json() as { access_token?: string };
    if (!payload.access_token) throw new Error('Kein Access-Token erhalten.');
    token = payload.access_token;
    const me = await requestAuthProfile();
    if (!me.ok) throw new Error('Anmeldung gültig, aber kein SquadHub-Benutzerrecht vorhanden.');
    authProfile.value = await me.json() as AdminProfile;
  } catch (error) {
    clearAuth();
    authError.value = error instanceof Error ? error.message : 'Login fehlgeschlagen.';
  } finally {
    authLoading.value = false;
  }
  return true;
}

async function initializeWebAuth() {
  if (!supportsGoogle) return false;

  const page = new URL(window.location.href);
  const loginResult = page.searchParams.get('login');
  if (loginResult === 'failed' || loginResult === 'unprovisioned') {
    page.searchParams.delete('login');
    window.history.replaceState({}, document.title, page.toString());
    authError.value = loginResult === 'unprovisioned'
      ? 'Dieses Google-Konto ist noch keinem SquadHub-Konto zugeordnet.'
      : 'Die Google-Anmeldung ist fehlgeschlagen. Bitte versuche es erneut.';
  }

  authLoading.value = true;
  try {
    const providers = await fetch(`${apiBase}/api/v1/auth/providers`, { cache: 'no-store' });
    if (!providers.ok) return false;
    googleEnabled.value = (await providers.json() as { google?: boolean }).google === true;
    if (!googleEnabled.value) return false;

    const me = await requestAuthProfile();
    if (me.ok) authProfile.value = await me.json() as AdminProfile;
    else if (me.status !== 401) authError.value = 'Die SquadHub-Sitzung konnte nicht geladen werden.';
    return true;
  } catch {
    authError.value = 'Die Anmeldung ist momentan nicht erreichbar.';
    return googleEnabled.value;
  } finally {
    authLoading.value = false;
  }
}

export async function initializeAuth() {
  if (await initializeWebAuth() || !isOidcConfigured()) return;
  void handleOidcCallback(window.location.href);
  if (Capacitor.isNativePlatform()) {
    void CapacitorApp.addListener('appUrlOpen', ({ url }) => {
      void handleOidcCallback(url);
    });
  }
}
