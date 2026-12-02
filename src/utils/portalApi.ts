import { Capacitor } from '@capacitor/core';

const PORTAL_API_BASE =
  (import.meta as any).env?.VITE_PORTAL_API_BASE || 'https://erp.apecpowersolutions.com';

/**
 * Resolves relative `/api/...` routes to the hosted production domain when running inside
 * Capacitor native WebViews (`https://localhost` / `capacitor://localhost`).
 */
export function resolvePortalApiEndpoint(path: string): string {
  if (typeof window === 'undefined') return path;
  const origin = window.location?.origin || '';
  if (
    Capacitor.isNativePlatform() ||
    origin === 'https://localhost' ||
    origin === 'http://localhost' ||
    origin.startsWith('capacitor://')
  ) {
    return `${PORTAL_API_BASE}${path}`;
  }
  return path;
}
