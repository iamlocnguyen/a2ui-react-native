export class ApiConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ApiConfigError';
  }
}

export function parseApiBaseUrl(rawUrl: string | undefined): string {
  if (typeof rawUrl !== 'string' || rawUrl.trim().length === 0) {
    throw new ApiConfigError('EXPO_PUBLIC_API_BASE_URL is missing or empty.');
  }

  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new ApiConfigError('EXPO_PUBLIC_API_BASE_URL is not a valid URL.');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new ApiConfigError(
      `Unsupported URL protocol '${parsed.protocol}'. Only http: and https: are allowed.`
    );
  }

  if (parsed.username || parsed.password) {
    throw new ApiConfigError('API base URL must not contain embedded credentials.');
  }

  // Normalize away trailing slashes and ignore accidental query/hash fragments
  const originAndPath = `${parsed.origin}${parsed.pathname}`.replace(/\/+$/, '');
  return originAndPath;
}

export function getApiBaseUrl(): string {
  return parseApiBaseUrl(process.env.EXPO_PUBLIC_API_BASE_URL);
}
