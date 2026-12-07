const API_BASE = import.meta.env.VITE_API_URL ?? '/api/v1';
const TOKEN_KEY = 'pawn_token';

let authToken: string | null =
  typeof localStorage !== 'undefined' ? localStorage.getItem(TOKEN_KEY) : null;

export function setAuthToken(token: string | null) {
  authToken = token;
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

export function getAuthToken() {
  if (typeof localStorage !== 'undefined') {
    const stored = localStorage.getItem(TOKEN_KEY);
    if (stored !== authToken) authToken = stored;
  }
  return authToken;
}

type UnauthorizedHandler = () => void;
let onUnauthorized: UnauthorizedHandler | null = null;

export function setUnauthorizedHandler(handler: UnauthorizedHandler | null) {
  onUnauthorized = handler;
}

function handleUnauthorized(status: number, code?: string) {
  if (status !== 401 && code !== 'INVALID_TOKEN' && code !== 'UNAUTHORIZED') return;
  setAuthToken(null);
  localStorage.removeItem('pawn_user');
  onUnauthorized?.();
}

/** Append branchId query param for branch-scoped API calls */
export function withBranch(path: string, branchId: number): string {
  const sep = path.includes('?') ? '&' : '?';
  return `${path}${sep}branchId=${branchId}`;
}

/** Error from the API, keeping its code (e.g. LTV_EXCEEDED) and details for the screen. */
export class ApiError extends Error {
  constructor(
    message: string,
    public code: string,
    public status: number,
    public details?: unknown
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

/** The action was not done yet: it was sent to an approver (HTTP 202). */
export class ApprovalPendingError extends ApiError {
  constructor(public approvalRequestId: number, public types: string[]) {
    super('Sent for approval', 'APPROVAL_REQUIRED', 202, { approvalRequestId, types });
    this.name = 'ApprovalPendingError';
  }
}

export function isApprovalPending(e: unknown): e is ApprovalPendingError {
  return e instanceof ApprovalPendingError;
}

export const APPROVAL_EVENT = 'pawn:approval-requested';

function checkApproval(status: number, data: unknown) {
  const d = data as { approvalRequired?: boolean; approvalRequestId?: number; types?: string[] } | null;
  if (status === 202 && d?.approvalRequired) {
    const err = new ApprovalPendingError(d.approvalRequestId ?? 0, d.types ?? []);
    if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(APPROVAL_EVENT, { detail: err }));
    throw err;
  }
}

export type ApiResponse<T> =
  | { success: true; data: T }
  | { success: false; error: { code: string; message: string; details?: unknown } };

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(init?.headers as Record<string, string>),
  };
  const token = getAuthToken();
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(`${API_BASE}${path}`, {
    headers,
    ...init,
  });

  const body = (await res.json()) as ApiResponse<T>;
  if (!body.success) {
    handleUnauthorized(res.status, body.error?.code);
    throw new ApiError(body.error?.message ?? 'Request failed', body.error?.code ?? 'ERROR', res.status, body.error?.details);
  }
  checkApproval(res.status, body.data);
  return body.data;
}

export const api = {
  get: <T>(path: string) => request<T>(path),
  post: <T>(path: string, data: unknown) =>
    request<T>(path, { method: 'POST', body: JSON.stringify(data) }),
  put: <T>(path: string, data: unknown) =>
    request<T>(path, { method: 'PUT', body: JSON.stringify(data) }),
  delete: <T>(path: string, data?: unknown) =>
    request<T>(path, {
      method: 'DELETE',
      ...(data ? { body: JSON.stringify(data) } : {}),
    }),
  patch: <T>(path: string, data: unknown) =>
    request<T>(path, { method: 'PATCH', body: JSON.stringify(data) }),
  upload: async <T>(path: string, formData: FormData): Promise<T> => {
    const headers: Record<string, string> = {};
    const token = getAuthToken();
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await fetch(`${API_BASE}${path}`, { method: 'POST', headers, body: formData });
    const body = (await res.json()) as ApiResponse<T>;
    if (!body.success) {
      handleUnauthorized(res.status, body.error?.code);
      throw new ApiError(body.error?.message ?? 'Upload failed', body.error?.code ?? 'ERROR', res.status, body.error?.details);
    }
    return body.data;
  },
  /** Download a file (CSV etc.) with the auth header and save it in the browser. */
  download: async (path: string, fileName: string) => {
    const headers: Record<string, string> = {};
    const token = getAuthToken();
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await fetch(`${API_BASE}${path}`, { headers });
    if (!res.ok) {
      handleUnauthorized(res.status);
      throw new ApiError('Download failed', 'ERROR', res.status);
    }
    const url = URL.createObjectURL(await res.blob());
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  },
};
