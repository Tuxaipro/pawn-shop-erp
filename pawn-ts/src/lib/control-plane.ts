import { AppError } from '../shared/errors.js';
import { controlPlaneSecret, SIGNATURE_HEADER, signRequest } from './internal-auth.js';

/** ERP → control plane (admin API). Not configured on on-premise installs or in plain development. */
export function controlPlaneUrl(): string | null {
  return process.env.CONTROL_PLANE_URL?.replace(/\/+$/, '') || null;
}

export function controlPlaneConfigured() {
  return !!controlPlaneUrl() && !!controlPlaneSecret();
}

export async function callControlPlane<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
  const base = controlPlaneUrl();
  const secret = controlPlaneSecret();
  if (!base || !secret) throw new AppError(503, 'NOT_CONFIGURED', 'Billing is not connected on this installation');
  const raw = body === undefined ? '' : JSON.stringify(body);
  const url = new URL(base + path);
  const res = await fetch(url, {
    method,
    headers: {
      'content-type': 'application/json',
      [SIGNATURE_HEADER]: signRequest(secret, method, url.pathname + url.search, raw),
    },
    body: method === 'GET' ? undefined : raw,
    signal: AbortSignal.timeout(10_000),
  }).catch((e: Error) => {
    throw new AppError(502, 'CONTROL_PLANE_DOWN', `Billing service is not reachable (${e.message})`);
  });
  const json = (await res.json().catch(() => null)) as { success?: boolean; data?: T; error?: { code: string; message: string } } | null;
  if (!res.ok || !json?.success) {
    throw new AppError(res.status >= 500 ? 502 : res.status, json?.error?.code ?? 'CONTROL_PLANE_ERROR', json?.error?.message ?? `Billing service error ${res.status}`);
  }
  return json.data as T;
}
