import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { api, getToken, setToken, setUnauthorizedHandler } from './api';

export interface AdminUser {
  id: number;
  name: string;
  mobile: string | null;
  role: 'owner' | 'sales' | 'support' | 'finance';
  totpEnabled: boolean;
  permissions: string[];
}

interface Ctx {
  user: AdminUser | null;
  loading: boolean;
  signIn: (token: string, user: AdminUser) => void;
  signOut: () => void;
  can: (p: string) => boolean;
  refresh: () => Promise<void>;
}

const AuthCtx = createContext<Ctx | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AdminUser | null>(null);
  const [loading, setLoading] = useState(!!getToken());
  const refresh = async () => {
    setUser(await api.get<AdminUser>('/admin/auth/me'));
  };
  useEffect(() => {
    setUnauthorizedHandler(() => {
      setToken(null);
      setUser(null);
    });
    if (!getToken()) return;
    refresh()
      .catch(() => setToken(null))
      .finally(() => setLoading(false));
  }, []);
  return (
    <AuthCtx.Provider
      value={{
        user,
        loading,
        refresh,
        signIn: (t, u) => {
          setToken(t);
          setUser(u);
        },
        signOut: () => {
          setToken(null);
          setUser(null);
        },
        can: (p) => !!user?.permissions.includes(p),
      }}
    >
      {children}
    </AuthCtx.Provider>
  );
}

export function useAuth() {
  const c = useContext(AuthCtx);
  if (!c) throw new Error('AuthProvider missing');
  return c;
}
