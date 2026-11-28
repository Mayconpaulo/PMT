import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  apiFetch,
  getOfflineQueue,
  syncOfflineQueueToServer,
} from '../lib/api';
import {
  clearFirestoreSession,
  firestoreCheckUserAccess,
  firestoreLoginWithPassword,
  firestoreSetInitialPassword,
  getActiveSessionUserId,
} from '../lib/firestoreStore';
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

function formatReadableError(err: unknown, fallback: string): string {
  if (!(err instanceof Error)) return fallback;
  const raw = err.message;
  try {
    const parsed = JSON.parse(raw) as { error?: string };
    if (parsed?.error) {
      if (parsed.error.includes('Quota exceeded')) {
        return 'Cota diária do Firestore atingida. A cota reinicia automaticamente no próximo dia.';
      }
      if (parsed.error.includes('offline') || parsed.error.includes('Failed to get document')) {
        return 'Sem conexão com o banco de dados Firebase Firestore. Verifique sua internet e tente novamente.';
      }
      return `Erro ao acessar o banco Firestore: ${parsed.error}`;
    }
  } catch {
    // Plain user-facing Portuguese error
  }
  return raw || fallback;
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
    if (!getActiveSessionUserId()) {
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
      setAuthError(formatReadableError(err, 'Falha ao carregar sessão.'));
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
      if (getActiveSessionUserId()) {
        void syncOfflineNow();
        void refreshProfile();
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
      return await firestoreCheckUserAccess(identifier);
    } catch (err: unknown) {
      const msg = formatReadableError(err, 'Não foi possível verificar o usuário.');
      setAuthError(msg);
      throw err;
    }
  };

  const setInitialPassword = async (identifier: string, password: string) => {
    setAuthError(null);
    try {
      const user = await firestoreSetInitialPassword(identifier, password);
      setProfile(user);
      await refreshProfile();
      if (navigator.onLine) {
        await syncOfflineNow();
      }
    } catch (err: unknown) {
      const msg = formatReadableError(err, 'Erro ao salvar a senha inicial.');
      setAuthError(msg);
      throw err;
    }
  };

  const signInWithPassword = async (identifier: string, password: string): Promise<LoginResult> => {
    setAuthError(null);
    try {
      const result = await firestoreLoginWithPassword(identifier, password);
      if (result.needsPasswordSetup) {
        return {
          needsPasswordSetup: true,
          username: result.username,
          displayName: result.displayName,
        };
      }
      setProfile(result.user);
      await refreshProfile();
      if (navigator.onLine) {
        await syncOfflineNow();
      }
      return {};
    } catch (err: unknown) {
      const msg = formatReadableError(err, 'Usuário ou senha inválidos.');
      setAuthError(msg);
      throw err;
    }
  };

  const logout = async () => {
    clearFirestoreSession();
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
