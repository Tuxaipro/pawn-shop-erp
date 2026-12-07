import { api, setAuthToken } from './client';

export interface AuthUser {
  id: number;
  mobileNo: string | null;
  name: string;
  role: string;
  branchId: number | null;
  preferredLanguage: string;
  isActive?: boolean;
  sessionTimeoutMinutes?: number;
  branch?: { id: number; code: string; name: string } | null;
}

export interface UserRecord {
  id: number;
  mobileNo: string | null;
  name: string;
  role: string;
  branchId: number | null;
  branchName: string | null;
  isActive: boolean;
  /** False for logins made before mobile + MPIN sign-in: they cannot sign in until an MPIN is set. */
  hasMpin: boolean;
  /** Set while the login is locked after 5 wrong MPINs. */
  lockedUntil: string | null;
  preferredLanguage: string;
  createdOn: string;
}

export type CreateUserInput = {
  mobileNo: string;
  mpin: string;
  name: string;
  role: string;
  branchId?: number | null;
  preferredLanguage?: string;
};

export type UpdateUserInput = {
  mobileNo?: string;
  name?: string;
  role?: string;
  branchId?: number | null;
  preferredLanguage?: string;
};

export interface RoleMatrix {
  roles: Array<{
    role: string;
    label: string;
    permissions: string[];
  }>;
  permissions: string[];
}

export const authApi = {
  /** Shop whose own sub-domain this page is on (null on a shared address). */
  hostShop: () => api.get<{ slug: string; name: string; languages?: string[] } | null>('/auth/shop'),
  /** Mobile + 6-digit MPIN. `shop` (shop code) is needed only on the shared address. */
  login: async (mobile: string, mpin: string, shop?: string) => {
    const data = await api.post<{
      token: string;
      user: AuthUser;
      sessionTimeoutMinutes: number;
    }>('/auth/login', { mobile, mpin, ...(shop ? { shop } : {}) });
    setAuthToken(data.token);
    localStorage.setItem('pawn_user', JSON.stringify(data.user));
    localStorage.setItem('pawn_session_minutes', String(data.sessionTimeoutMinutes));
    return data;
  },
  /** One-time sign-in link from signup or Cyberzio support (code from the URL #fragment). */
  handoff: async (code: string) => {
    const data = await api.post<{ token: string; user: AuthUser; sessionTimeoutMinutes: number; support: string | null }>(
      '/auth/handoff',
      { code }
    );
    setAuthToken(data.token);
    localStorage.setItem('pawn_user', JSON.stringify(data.user));
    localStorage.setItem('pawn_session_minutes', String(data.sessionTimeoutMinutes));
    return data;
  },
  me: () => api.get<AuthUser>('/auth/me'),
  logout: () => {
    setAuthToken(null);
    localStorage.removeItem('pawn_user');
    localStorage.removeItem('pawn_session_minutes');
  },
  listUsers: () => api.get<UserRecord[]>('/auth/users'),
  createUser: (data: CreateUserInput) => api.post<UserRecord>('/auth/users', data),
  updateUser: (id: number, data: UpdateUserInput) =>
    api.put<UserRecord>(`/auth/users/${id}`, data),
  /** Owner sets or resets a staff MPIN (also unlocks the login). */
  setUserMpin: (id: number, mpin: string) => api.put<UserRecord>(`/auth/users/${id}/mpin`, { mpin }),
  changeOwnMpin: (currentMpin: string, newMpin: string) => api.post<{ ok: boolean }>('/auth/me/mpin', { currentMpin, newMpin }),
  setUserActive: (id: number, isActive: boolean) =>
    api.patch<{ id: number; isActive: boolean }>(`/auth/users/${id}/status`, { isActive }),
  listRoles: () => api.get<RoleMatrix>('/auth/roles'),
};
