import { dispatchFirestoreApi } from './firestoreStore';

const CACHE_PREFIX = 'siga_pmt_cache_v2:';
const QUEUE_KEY = 'siga_pmt_offline_queue_v1';

export function resolveApiUrl(path: string): string {
  return path;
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
  const isGet = !options.method || options.method.toUpperCase() === 'GET';
  const cacheable = options.cacheable ?? isGet;

  try {
    const data = await dispatchFirestoreApi<T>(path, options);
    if (cacheable && isGet) {
      const savedAt = setCachedValue(path, data);
      return { data, fromCache: false, cachedAt: savedAt };
    }
    return { data, fromCache: false };
  } catch (err) {
    if (cacheable && isGet && !navigator.onLine) {
      const cached = getCachedValue<T>(path);
      if (cached) {
        return { data: cached.data, fromCache: true, cachedAt: cached.savedAt };
      }
    }
    throw err;
  }
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Falha ao ler arquivo selecionado.'));
    reader.readAsDataURL(file);
  });
}

function compressImageToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        const maxDim = 960;
        let width = img.width;
        let height = img.height;
        if (width > maxDim || height > maxDim) {
          const ratio = Math.min(maxDim / width, maxDim / height);
          width = Math.max(1, Math.round(width * ratio));
          height = Math.max(1, Math.round(height * ratio));
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          URL.revokeObjectURL(url);
          reject(new Error('Falha ao processar imagem no navegador.'));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        let quality = 0.72;
        let dataUrl = canvas.toDataURL('image/jpeg', quality);
        while (dataUrl.length > 240_000 && quality > 0.3) {
          quality -= 0.12;
          dataUrl = canvas.toDataURL('image/jpeg', quality);
        }
        URL.revokeObjectURL(url);
        resolve(dataUrl);
      } catch {
        URL.revokeObjectURL(url);
        reject(new Error('Falha ao comprimir imagem.'));
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Imagem inválida ou corrompida.'));
    };
    img.src = url;
  });
}

export async function uploadFile(file: File): Promise<{ fileUrl: string; fileName: string }> {
  if (file.type.startsWith('image/')) {
    const dataUrl = await compressImageToDataUrl(file);
    return { fileUrl: dataUrl, fileName: file.name };
  }
  if (file.size > 180 * 1024) {
    throw new Error(
      'Para documentos não-imagem (PDF/GLB), utilize arquivos de até 180 KB para armazenamento direto no Firestore.'
    );
  }
  const dataUrl = await readFileAsDataUrl(file);
  return { fileUrl: dataUrl, fileName: file.name };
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
  return fileUrl;
}
