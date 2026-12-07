import { api, withBranch } from './client';

export type PacketStatus = 'in_vault' | 'at_bank' | 'release_pending' | 'released' | 'auction_hold' | 'auctioned';

export interface Packet {
  id: number;
  code: string;
  status: PacketStatus;
  lockerNo: string | null;
  sealNo: string | null;
  sealedWeight: number | null;
  lastScannedAt: string | null;
  movedAt: string;
  loanId: number;
  receiptNo: number;
  loanDate: string;
  loanAmount: number;
  netWeightGold: number;
  netWeightSilver: number;
  loanClosed: boolean;
  customerName: string;
  aadhaarLast4: string | null;
}

export interface PacketDetail extends Packet {
  movements: { action: string; at: string; lockerNo: string | null; note: string | null; userId: number | null }[];
}

export interface VaultSummary {
  goldPackets: number;
  goldWeight: number;
  silverPackets: number;
  silverWeight: number;
  atBank: number;
  bankBatches: number;
  releasePending: number;
  lockers: { locker: string; count: number }[];
  lastCheck: { id: number; finishedAt: string | null; expected: number; found: number } | null;
  openCheckId: number | null;
}

export interface StockCheck {
  id: number;
  status: 'open' | 'done';
  startedAt: string;
  finishedAt: string | null;
  expected: number;
  scanned: number;
  found: number;
  missing: { code: string; receiptNo: number; lockerNo: string | null }[];
  extra: { code: string; lockerNo: string | null; reason: string }[];
  wrongLocker: { code: string; receiptNo: number; expected: string | null; found: string | null }[];
}

export interface PacketLabel {
  code: string;
  receiptNo: number;
  loanDate: string;
  netWeight: number;
  metal: 'gold' | 'silver';
  lockerNo: string | null;
}

export const vaultApi = {
  settings: () => api.get<{ mode: 'simple' | 'full'; scanToRelease: boolean }>('/vault/settings'),
  updateSettings: (data: { mode?: 'simple' | 'full'; scanToRelease?: boolean }) => api.put<{ mode: 'simple' | 'full'; scanToRelease: boolean }>('/vault/settings', data),
  summary: (branchId: number) => api.get<VaultSummary>(withBranch('/vault/summary', branchId)),
  packets: (branchId: number, p: { status?: string; q?: string; page?: number }) => {
    const qs = new URLSearchParams({ page: String(p.page ?? 1), ...(p.status ? { status: p.status } : {}), ...(p.q ? { q: p.q } : {}) });
    return api.get<{ items: Packet[]; total: number; page: number; limit: number }>(withBranch(`/vault/packets?${qs}`, branchId));
  },
  lookup: (branchId: number, code: string) => api.get<PacketDetail>(withBranch(`/vault/lookup?code=${encodeURIComponent(code)}`, branchId)),
  update: (branchId: number, code: string, data: { lockerNo?: string | null; sealNo?: string | null; sealedWeight?: number | null }) =>
    api.put<PacketDetail>(`/vault/packets/${encodeURIComponent(code)}`, { ...data, branchId }),
  labels: (branchId: number, data: { loanIds?: number[]; codes?: string[] }) => api.post<PacketLabel[]>('/vault/labels', { ...data, branchId }),
  releases: (branchId: number) => api.get<(Packet & { approvalRequestId: number | null; requestedAt: string | null })[]>(withBranch('/vault/releases', branchId)),
  release: (branchId: number, data: { scan: string; loanId?: number; idChecked: boolean }) =>
    api.post<{ code: string; receiptNo: number; status: 'released' }>('/vault/release', { ...data, branchId }),
  checks: (branchId: number) =>
    api.get<{ id: number; status: string; startedAt: string; finishedAt: string | null; expected: number; found: number; missing: number; extra: number; wrongLocker: number }[]>(withBranch('/vault/checks', branchId)),
  startCheck: (branchId: number) => api.post<StockCheck>('/vault/checks', { branchId }),
  getCheck: (branchId: number, id: number) => api.get<StockCheck>(withBranch(`/vault/checks/${id}`, branchId)),
  scanInCheck: (branchId: number, id: number, scan: string, lockerNo?: string) =>
    api.post<{ code: string; result: string; expectedLocker: string | null; scanned: number; expected: number }>(`/vault/checks/${id}/scan`, { branchId, scan, lockerNo: lockerNo || null }),
  finishCheck: (branchId: number, id: number) => api.post<StockCheck>(`/vault/checks/${id}/finish`, { branchId }),
};
