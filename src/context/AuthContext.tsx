import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  apiFetch,
  getNativeAuthToken,
  getOfflineQueue,
  resolveApiUrl,
  setNativeAuthToken,
  syncOfflineQueueToServer,
} from '../lib/api';
import type { AppUser, UserPermissions } from '../types/fleet';

export interface CheckUserResult {
  nextStep: 'set_password' | 'password';
  username?: string;
  displayName?: string;
}

export interface LoginResult {
  needsPasswordSetup?: boolean;
  username?: string;
  displayName?: string;
}

interface AuthContextValue {
  profile: AppUser | null;
  loading: boolean;
  authError: string | null;
  unreadNotifications: number;
  pushConfigured: boolean;
  isOnline: boolean;
  usingCachedData: boolean;
  lastSyncedAt: string | null;
  offlineQueueCount: number;
  checkUserAccess: (identifier: string) => Promise<CheckUserResult>;
  setInitialPassword: (identifier: string, password: string) => Promise<void>;
  signInWithPassword: (identifier: string, password: string) => Promise<LoginResult>;
  clearAuthError: () => void;
  logout: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  syncOfflineNow: () => Promise<{ synced: number; failed: number }>;
  markCacheState: (fromCache: boolean, cachedAt?: string) => void;
  can: (perm: keyof Omit<UserPermissions, 'allowedCategoryIds'>) => boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [profile, setProfile] = useState<AppUser | null>(null);
  const [loading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const [pushConfigured, setPushConfigured] = useState(false);
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [usingCachedData, setUsingCachedData] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [offlineQueueCount, setOfflineQueueCount] = useState(() => getOfflineQueue().length);

  const clearAuthError = useCallback(() => setAuthError(null), []);

  const refreshProfile = useCallback(async () => {
    if (!getNativeAuthToken()) {
      setProfile(null);
      setUnreadNotifications(0);
      return;
    }
    try {
      setAuthError(null);
      const { data, fromCache, cachedAt } = await apiFetch<{
        user: AppUser;
        unreadNotifications: number;
        pushConfigured: boolean;
      }>('/api/me');
      setProfile(data.user);
      setUnreadNotifications(data.unreadNotifications ?? 0);
      setPushConfigured(Boolean(data.pushConfigured));
      setUsingCachedData(fromCache);
      if (cachedAt) setLastSyncedAt(cachedAt);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Falha ao carregar sessão.';
      setAuthError(msg);
      setProfile(null);
    }
  }, []);

  const syncOfflineNow = useCallback(async () => {
    const res = await syncOfflineQueueToServer();
    setOfflineQueueCount(getOfflineQueue().length);
    if (res.synced > 0) {
      await refreshProfile();
    }
    return res;
  }, [refreshProfile]);

  useEffect(() => {
    const onOnline = () => {
      setIsOnline(true);
      setUsingCachedData(false);
      if (getNativeAuthToken()) {
        syncOfflineNow();
        refreshProfile();
      }
    };
    const onOffline = () => setIsOnline(false);
    const onQueueChange = () => setOfflineQueueCount(getOfflineQueue().length);

    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    window.addEventListener('siga-offline-queue-changed', onQueueChange);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('siga-offline-queue-changed', onQueueChange);
    };
  }, [refreshProfile, syncOfflineNow]);

  const checkUserAccess = async (identifier: string): Promise<CheckUserResult> => {
    setAuthError(null);
    try {
      const res = await fetch(resolveApiUrl('/api/auth/check-user'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: identifier.trim() }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        if (res.status === 404 && !json?.error) {
          throw new Error(
            'Servidor backend (/api) não encontrado neste domínio. Publique o backend junto ou acesse pelo link do Cloud Run.'
          );
        }
        throw new Error(json?.error || `Não foi possível verificar o usuário (HTTP ${res.status}).`);
      }
      return json as CheckUserResult;
    } catch (err: unknown) {
      const msg =
        err instanceof Error ? err.message : 'Não foi possível conectar ao servidor de autenticação.';
      setAuthError(msg);
      throw err;
    }
  };

  const setInitialPassword = async (identifier: string, password: string) => {
    setAuthError(null);
    try {
      const res = await fetch(resolveApiUrl('/api/auth/set-initial-password'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: identifier.trim(), password }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(json?.error || `Não foi possível definir a senha (HTTP ${res.status}).`);
      }
      setNativeAuthToken(json.token);
      setProfile(json.user);
      await refreshProfile();
      if (navigator.onLine) {
        await syncOfflineNow();
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Erro ao salvar a senha inicial.';
      setAuthError(msg);
      throw err;
    }
  };

  const signInWithPassword = async (identifier: string, password: string): Promise<LoginResult> => {
    setAuthError(null);
    try {
      const res = await fetch(resolveApiUrl('/api/auth/login'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: identifier.trim(), password }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(json?.error || `Usuário ou senha inválidos (HTTP ${res.status}).`);
      }
      if (json?.needsPasswordSetup) {
        return {
          needsPasswordSetup: true,
          username: json.username,
          displayName: json.displayName,
        };
      }
      setNativeAuthToken(json.token);
      setProfile(json.user);
      await refreshProfile();
      if (navigator.onLine) {
        await syncOfflineNow();
      }
      return {};
    } catch (err: unknown) {
      const msg =
        err instanceof Error ? err.message : 'Não foi possível conectar ao servidor de autenticação.';
      setAuthError(msg);
      throw err;
    }
  };

  const logout = async () => {
    setNativeAuthToken(null);
    setProfile(null);
    setUnreadNotifications(0);
    setAuthError(null);
  };

  const markCacheState = useCallback((fromCache: boolean, cachedAt?: string) => {
    setUsingCachedData(fromCache);
    if (cachedAt) setLastSyncedAt(cachedAt);
  }, []);

  const can = useCallback(
    (perm: keyof Omit<UserPermissions, 'allowedCategoryIds'>) => {
      if (!profile || !profile.isActive) return false;
      if (profile.role === 'chefe') return true;
      return Boolean(profile.permissions?.[perm]);
    },
    [profile]
  );

  return (
    <AuthContext.Provider
      value={{
        profile,
        loading,
        authError,
        unreadNotifications,
        pushConfigured,
        isOnline,
        usingCachedData,
        lastSyncedAt,
        offlineQueueCount,
        checkUserAccess,
        setInitialPassword,
        signInWithPassword,
        clearAuthError,
        logout,
        refreshProfile,
        syncOfflineNow,
        markCacheState,
        can,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth deve ser utilizado dentro de AuthProvider.');
  return ctx;
}
