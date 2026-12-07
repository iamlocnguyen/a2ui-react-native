const DEFAULT_API_BASE_URL = 'http://127.0.0.1:8080';

export function getApiBaseUrl(): string {
  const configured = process.env.EXPO_PUBLIC_API_BASE_URL?.trim();
  const raw = configured && configured.length > 0 ? configured : DEFAULT_API_BASE_URL;
  return raw.replace(/\/+$/, '');
}
