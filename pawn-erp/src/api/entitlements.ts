import { api } from './client';

export type Feature =
  | 'repledge'
  | 'auctions'
  | 'investments'
  | 'gl'
  | 'whatsapp'
  | 'upi'
  | 'portal'
  | 'approvals'
  | 'vault'
  | 'registers'
  | 'gst'
  | 'api';

export interface Entitlements {
  plan: string;
  status: 'active' | 'read_only' | 'suspended' | 'cancelled';
  maxBranches: number | null;
  maxStaff: number | null;
  features: Feature[];
  source: 'control_plane' | 'licence' | 'none';
  /** saas = subscription (plan decides modules); onprem = standalone install (shop switches modules) */
  mode: 'saas' | 'onprem';
  readOnly: boolean;
  /** Name of the Cyberzio person when this is a logged support session */
  support: string | null;
}

export const entitlementsApi = {
  get: () => api.get<Entitlements>('/entitlements'),
};
