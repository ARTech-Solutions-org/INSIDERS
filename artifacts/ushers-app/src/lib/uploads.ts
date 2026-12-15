import { getAuthToken } from './auth';

function getApiBaseUrl(): string {
  return import.meta.env.VITE_API_URL?.replace(/\/+$/, '') || '';
}

export async function uploadToR2(
  file: File,
  type: string,
  options?: { registration?: boolean },
): Promise<{ url: string; key: string }> {
  const baseUrl = getApiBaseUrl();
  const isRegistration = options?.registration === true;
  const endpoint = isRegistration ? '/api/uploads/registration' : '/api/uploads/presigned-url';
  const token = isRegistration ? null : getAuthToken();

  const res = await fetch(`${baseUrl}${endpoint}`, {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({
      filename: file.name,
      contentType: file.type,
      size: file.size,
      type,
    }),
  });

  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.error || 'Failed to get upload URL');
  }

  const { url, key } = await res.json();

  const uploadRes = await fetch(url, {
    method: 'PUT',
    headers: { 'Content-Type': file.type },
    body: file,
  });

  if (!uploadRes.ok) {
    throw new Error('Failed to upload file');
  }

  return { url: `${baseUrl}/api/uploads/read?key=${encodeURIComponent(key)}`, key };
}

export function getImageUrl(key?: string | null): string | undefined {
  if (!key) return undefined;
  const baseUrl = getApiBaseUrl();
  return `${baseUrl}/api/uploads/read?key=${encodeURIComponent(key)}`;
}

export function resolveMediaUrl(url?: string | null, key?: string | null): string | undefined {
  if (url && !url.includes('/api/uploads/read')) return url;
  return getImageUrl(key) || url || undefined;
}
