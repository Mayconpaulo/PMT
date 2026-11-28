const CACHE_PREFIX = 'siga_pmt_cache_v1:';
const QUEUE_KEY = 'siga_pmt_offline_queue_v1';
const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || '').trim().replace(/\/+$/, '');

export function resolveApiUrl(path: string): string {
  if (!API_BASE_URL || !path.startsWith('/api/')) return path;
  return `${API_BASE_URL}${path}`;
}

export interface OfflineQueuedRequest {
  id: string;
  createdAt: string;
  vehiclePrefix: string;
  payload: {
    vehicleId: number;
    requestType: 'odometer' | 'maintenance' | 'oil_change' | 'status' | 'vehicle_data' | 'fuel';
    fieldName?: string;
    proposedValue: Record<string, unknown>;
    justification: string;
    attachmentUrl?: string | null;
    offlineClientId: string;
  };
}

interface CacheEnvelope<T> {
  savedAt: string;
  data: T;
}

let inMemorySessionToken: string | null = null;

export function setNativeAuthToken(token: string | null) {
  inMemorySessionToken = token;
}

export function getNativeAuthToken(): string | null {
  return inMemorySessionToken;
}

export async function getAuthToken(): Promise<string | null> {
  return inMemorySessionToken;
}

export function getCachedValue<T>(path: string): CacheEnvelope<T> | null {
  try {
    const raw = localStorage.getItem(CACHE_PREFIX + path);
    if (!raw) return null;
    return JSON.parse(raw) as CacheEnvelope<T>;
  } catch {
    return null;
  }
}

function setCachedValue<T>(path: string, data: T): string {
  const savedAt = new Date().toISOString();
  try {
    const env: CacheEnvelope<T> = { savedAt, data };
    localStorage.setItem(CACHE_PREFIX + path, JSON.stringify(env));
  } catch {
    // Ignore storage quota errors cleanly
  }
  return savedAt;
}

export function getOfflineQueue(): OfflineQueuedRequest[] {
  try {
    const raw = localStorage.getItem(QUEUE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function enqueueOfflineRequest(
  vehiclePrefix: string,
  payload: Omit<OfflineQueuedRequest['payload'], 'offlineClientId'>
): OfflineQueuedRequest {
  const id = `off_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const item: OfflineQueuedRequest = {
    id,
    createdAt: new Date().toISOString(),
    vehiclePrefix,
    payload: {
      ...payload,
      offlineClientId: id,
    },
  };
  const current = getOfflineQueue();
  current.push(item);
  localStorage.setItem(QUEUE_KEY, JSON.stringify(current));
  window.dispatchEvent(new CustomEvent('siga-offline-queue-changed'));
  return item;
}

export function removeOfflineQueuedRequest(id: string) {
  const remaining = getOfflineQueue().filter((item) => item.id !== id);
  localStorage.setItem(QUEUE_KEY, JSON.stringify(remaining));
  window.dispatchEvent(new CustomEvent('siga-offline-queue-changed'));
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit & { cacheable?: boolean } = {}
): Promise<{ data: T; fromCache: boolean; cachedAt?: string }> {
  const token = await getAuthToken();
  const headers = new Headers(options.headers || {});
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  if (!(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const isGet = !options.method || options.method.toUpperCase() === 'GET';
  const cacheable = options.cacheable ?? isGet;

  try {
    const res = await fetch(resolveApiUrl(path), { ...options, headers });
    const contentType = res.headers.get('content-type') || '';
    const json = contentType.includes('application/json')
      ? await res.json()
      : null;

    if (!res.ok) {
      throw new Error(json?.error || `Erro na requisição (${res.status}).`);
    }

    if (cacheable && isGet) {
      const savedAt = setCachedValue(path, json);
      return { data: json as T, fromCache: false, cachedAt: savedAt };
    }
    return { data: json as T, fromCache: false };
  } catch (err) {
    // Offline fallback strictly for read-only GET queries with explicit stale notice
    if (cacheable && isGet && (!navigator.onLine || err instanceof TypeError)) {
      const cached = getCachedValue<T>(path);
      if (cached) {
        return { data: cached.data, fromCache: true, cachedAt: cached.savedAt };
      }
    }
    throw err;
  }
}

export async function uploadFile(file: File): Promise<{ fileUrl: string; fileName: string }> {
  const form = new FormData();
  form.append('file', file);
  const { data } = await apiFetch<{ fileUrl: string; fileName: string }>('/api/uploads', {
    method: 'POST',
    body: form,
    cacheable: false,
  });
  return data;
}

export async function syncOfflineQueueToServer(): Promise<{ synced: number; failed: number }> {
  if (!navigator.onLine) return { synced: 0, failed: 0 };
  const queue = getOfflineQueue();
  if (queue.length === 0) return { synced: 0, failed: 0 };

  let synced = 0;
  let failed = 0;

  for (const item of queue) {
    try {
      await apiFetch('/api/requests', {
        method: 'POST',
        body: JSON.stringify(item.payload),
        cacheable: false,
      });
      removeOfflineQueuedRequest(item.id);
      synced += 1;
    } catch {
      failed += 1;
    }
  }
  return { synced, failed };
}

export async function buildAuthenticatedFileUrl(fileUrl: string): Promise<string> {
  if (!fileUrl.startsWith('/api/files/')) return fileUrl;
  const resolved = resolveApiUrl(fileUrl);
  const token = await getAuthToken();
  if (!token) return resolved;
  const sep = resolved.includes('?') ? '&' : '?';
  return `${resolved}${sep}token=${encodeURIComponent(token)}`;
}
