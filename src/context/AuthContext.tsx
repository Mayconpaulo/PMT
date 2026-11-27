import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, User as FirebaseUser } from 'firebase/auth';
import { auth, googleAuthProvider } from '../lib/firebase';
import { apiFetch, getOfflineQueue, syncOfflineQueueToServer } from '../lib/api';
import type { AppUser, UserPermissions } from '../types/fleet';

interface AuthContextValue {
  firebaseUser: FirebaseUser | null;
  profile: AppUser | null;
  loading: boolean;
  authError: string | null;
  unreadNotifications: number;
  pushConfigured: boolean;
  isOnline: boolean;
  usingCachedData: boolean;
  lastSyncedAt: string | null;
  offlineQueueCount: number;
  signInWithGoogle: () => Promise<void>;
  logout: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  syncOfflineNow: () => Promise<{ synced: number; failed: number }>;
  markCacheState: (fromCache: boolean, cachedAt?: string) => void;
  can: (perm: keyof Omit<UserPermissions, 'allowedCategoryIds'>) => boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [profile, setProfile] = useState<AppUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const [pushConfigured, setPushConfigured] = useState(false);
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [usingCachedData, setUsingCachedData] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [offlineQueueCount, setOfflineQueueCount] = useState(() => getOfflineQueue().length);

  const refreshProfile = useCallback(async () => {
    if (!auth.currentUser) {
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
    const unsubscribe = onAuthStateChanged(auth, async (fbUser) => {
      setFirebaseUser(fbUser);
      if (fbUser) {
        await refreshProfile();
        if (navigator.onLine) {
          await syncOfflineNow();
        }
      } else {
        setProfile(null);
        setUnreadNotifications(0);
      }
      setLoading(false);
    });
    return () => unsubscribe();
  }, [refreshProfile, syncOfflineNow]);

  useEffect(() => {
    const onOnline = () => {
      setIsOnline(true);
      setUsingCachedData(false);
      if (auth.currentUser) {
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

  const signInWithGoogle = async () => {
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleAuthProvider);
    } catch (err: unknown) {
      const msg =
        err instanceof Error ? err.message : 'Não foi possível concluir a autenticação Google.';
      setAuthError(msg);
    }
  };

  const logout = async () => {
    await signOut(auth);
    setProfile(null);
    setUnreadNotifications(0);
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
        firebaseUser,
        profile,
        loading,
        authError,
        unreadNotifications,
        pushConfigured,
        isOnline,
        usingCachedData,
        lastSyncedAt,
        offlineQueueCount,
        signInWithGoogle,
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
