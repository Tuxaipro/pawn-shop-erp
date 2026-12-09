import { ApiError, type ApiResponse } from './client';
import type { CustomerStatement } from './customers';
import type { PaymentIntent, UpiPurpose } from './upi';

/** Customer portal API: its own token (WhatsApp OTP), kept apart from staff sign-in. */
export const API_BASE = import.meta.env.VITE_API_URL ?? '/api/v1';
const KEY = 'pawn_portal_token';

export function portalToken(shop: string) {
  try {
    const raw = sessionStorage.getItem(KEY);
    const v = raw ? (JSON.parse(raw) as { shop: string; token: string; exp: number }) : null;
    return v && v.shop === shop && v.exp > Date.now() ? v.token : null;
  } catch {
    return null;
  }
}

export function setPortalToken(shop: string, token: string | null, minutes = 15) {
  try {
    if (token) sessionStorage.setItem(KEY, JSON.stringify({ shop, token, exp: Date.now() + minutes * 60_000 }));
    else sessionStorage.removeItem(KEY);
  } catch {
    /* private mode */
  }
}

async function call<T>(shop: string, path: string, init?: { method?: string; body?: unknown }): Promise<T> {
  const token = portalToken(shop);
  const res = await fetch(`${API_BASE}/portal/${encodeURIComponent(shop)}${path}`, {
    method: init?.method ?? 'GET',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: init?.body !== undefined ? JSON.stringify(init.body) : undefined,
  });
  const body = (await res.json()) as ApiResponse<T>;
  if (!body.success) {
    if (res.status === 401) setPortalToken(shop, null);
    throw new ApiError(body.error.message, body.error.code, res.status, body.error.details);
  }
  return body.data;
}

export interface PortalLoan {
  id: number;
  receiptNo: string;
  loanDate: string;
  renewalDate: string;
  branchName: string;
  loanAmount: number;
  weight: number;
  items: string[];
  open: boolean;
  awaitingRelease: boolean;
  overdue: boolean;
  interestDue: number;
  closureAmount: number;
  canPayUpi: boolean;
}

export const portalApi = {
  info: (shop: string) => call<{ shopName: string; logoUrl: string; languages?: string[] }>(shop, ''),
  requestOtp: (shop: string, mobile: string) => call<{ sent: boolean }>(shop, '/otp', { method: 'POST', body: { mobile } }),
  verify: (shop: string, mobile: string, code: string) =>
    call<{ token: string; expiresInMinutes: number; name: string }>(shop, '/verify', { method: 'POST', body: { mobile, code } }),
  loans: (shop: string) => call<PortalLoan[]>(shop, '/loans'),
  payments: (shop: string) =>
    call<Array<{ id: number; receiptNo: string; purpose: UpiPurpose; amount: number; status: string; createdAt: string; confirmedAt: string | null }>>(shop, '/payments'),
  pay: (shop: string, loanId: number, purpose: UpiPurpose, amount?: number) =>
    call<PaymentIntent>(shop, `/loans/${loanId}/pay`, { method: 'POST', body: { purpose, amount } }),
  intent: (shop: string, id: number) => call<PaymentIntent>(shop, `/intents/${id}`),
  /** PDF copy of the customer's pawn ticket. */
  ticket: async (shop: string, loanId: number) => {
    const token = portalToken(shop);
    const res = await fetch(`${API_BASE}/portal/${encodeURIComponent(shop)}/loans/${loanId}/ticket.pdf`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!res.ok) {
      if (res.status === 401) setPortalToken(shop, null);
      throw new ApiError('Could not download the ticket', 'DOWNLOAD_FAILED', res.status);
    }
    return res.blob();
  },
  /** The signed-in customer's own statement (the server takes the customer from the token). */
  statement: (shop: string, range: { from?: string; to?: string }) => {
    const qs = new URLSearchParams();
    if (range.from) qs.set('from', range.from);
    if (range.to) qs.set('to', range.to);
    const q = qs.toString();
    return call<CustomerStatement>(shop, `/statement${q ? `?${q}` : ''}`);
  },
  /** URL of the customer's live-update stream (read with fetch + the portal token). */
  eventsUrl: (shop: string) => `${API_BASE}/portal/${encodeURIComponent(shop)}/events`,
  paid: (shop: string, id: number, utr?: string) => call<PaymentIntent>(shop, `/intents/${id}/paid`, { method: 'POST', body: { utr } }),
};
