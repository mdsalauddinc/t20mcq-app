import React, { createContext, useContext, useEffect, useState } from 'react';
import {
  apiFetchMe,
  apiLogin,
  apiLogout,
  apiRegister,
  getStoredToken,
  getStoredUser,
} from '../api/client';
import {
  flushPendingAttempts,
  isOnline,
  syncManifestFromServer,
} from '../services/syncService';
import { User } from '../types';

interface AuthContextValue {
  user: User | null;
  loading: boolean;
  online: boolean;
  login: (loginId: string, password: string) => Promise<void>;
  register: (payload: {
    name: string;
    identifier: string;
    password: string;
    password_confirmation: string;
  }) => Promise<void>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [online, setOnline] = useState(true);

  useEffect(() => {
    let mounted = true;
    (async () => {
      const [cachedUser, token, net] = await Promise.all([
        getStoredUser(),
        getStoredToken(),
        isOnline(),
      ]);

      if (!mounted) return;
      setOnline(net);
      if (cachedUser) setUser(cachedUser);

      if (net) {
        if (token) {
          try {
            const fresh = await apiFetchMe();
            if (mounted) setUser(fresh);
            await flushPendingAttempts();
          } catch {
            // Keep cached offline user if token check fails due to temporary network
          }
        }
        await syncManifestFromServer();
      }

      if (mounted) setLoading(false);
    })();

    return () => {
      mounted = false;
    };
  }, []);

  const login = async (loginId: string, password: string) => {
    const res = await apiLogin(loginId, password);
    setUser(res.user);
    await syncManifestFromServer();
    await flushPendingAttempts();
  };

  const register = async (payload: {
    name: string;
    identifier: string;
    password: string;
    password_confirmation: string;
  }) => {
    const res = await apiRegister(payload);
    setUser(res.user);
    await syncManifestFromServer();
  };

  const logout = async () => {
    await apiLogout();
    setUser(null);
    await syncManifestFromServer();
  };

  const refreshUser = async () => {
    const net = await isOnline();
    setOnline(net);
    if (net && (await getStoredToken())) {
      const fresh = await apiFetchMe();
      setUser(fresh);
    }
  };

  return (
    <AuthContext.Provider
      value={{ user, loading, online, login, register, logout, refreshUser }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
