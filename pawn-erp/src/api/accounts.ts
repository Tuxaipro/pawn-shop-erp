import { api, withBranch } from './client';

/** Drawer <-> safe moves and cash adjustments (the rest of the cash book is in modules.ts). */
export interface VaultMove {
  id: number;
  movementDate: string;
  direction: 'to_vault' | 'from_vault';
  amount: number;
  description: string;
  createdOn: string;
}

export interface CashAdjustment {
  id: number;
  adjustmentDate: string;
  amount: number;
  reason: string;
  createdOn: string;
}

function range(path: string, branchId: number, fromDate?: string, toDate?: string) {
  const q = new URLSearchParams();
  if (fromDate) q.set('fromDate', fromDate);
  if (toDate) q.set('toDate', toDate);
  const qs = q.toString();
  return withBranch(`${path}${qs ? `?${qs}` : ''}`, branchId);
}

export const cashBookApi = {
  vaultMoves: (branchId: number, fromDate?: string, toDate?: string) =>
    api.get<VaultMove[]>(range('/accounts/vault-moves', branchId, fromDate, toDate)),
  createVaultMove: (
    branchId: number,
    data: { movementDate: string; direction: 'to_vault' | 'from_vault'; amount: number; description?: string }
  ) => api.post<VaultMove>('/accounts/vault-moves', { ...data, branchId }),
  adjustments: (branchId: number, fromDate?: string, toDate?: string) =>
    api.get<CashAdjustment[]>(range('/accounts/adjustments', branchId, fromDate, toDate)),
  createAdjustment: (branchId: number, data: { adjustmentDate: string; amount: number; reason: string }) =>
    api.post<CashAdjustment>('/accounts/adjustments', { ...data, branchId }),
};
