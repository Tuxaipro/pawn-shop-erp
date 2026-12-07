import { api } from './client';

export type MessageStatus = 'pending' | 'sent' | 'delivered' | 'read' | 'failed' | 'skipped';

export interface MessageLogItem {
  id: number;
  channel: string;
  language: string;
  recipient: string;
  body: string;
  status: MessageStatus;
  error: string | null;
  attempts: number;
  templateKey: string | null;
  loanId: number | null;
  createdOn: string;
  sentOn: string | null;
  deliveredOn: string | null;
  readOn: string | null;
  nextAttemptAt: string | null;
}

export interface MessageTemplate {
  id: number;
  key: string;
  channel: string;
  bodyEn: string;
  bodyTa: string;
  waTemplateName: string | null;
  waCategory: string;
  paramOrder: string[] | null;
  waStatus: 'draft' | 'submitted' | 'approved' | 'rejected';
}

export const notificationsApi = {
  list: (params: { status?: MessageStatus; page?: number; limit?: number }) => {
    const q = new URLSearchParams();
    if (params.status) q.set('status', params.status);
    q.set('page', String(params.page ?? 1));
    q.set('limit', String(params.limit ?? 50));
    return api.get<{ items: MessageLogItem[]; pagination: { page: number; total: number; totalPages: number } }>(
      `/notifications?${q}`
    );
  },
  stats: (month?: string) =>
    api.get<{ month: string; rows: Array<{ branchId: number | null; status: string; count: number }> }>(
      `/notifications/stats${month ? `?month=${month}` : ''}`
    ),
  retry: (id: number) => api.post(`/notifications/${id}/retry`, {}),
  process: () => api.post<{ processed: number; sent: number; failed: number; deferred: number }>('/notifications/process', {}),
  templates: () => api.get<MessageTemplate[]>('/notifications/templates'),
  updateTemplate: (key: string, data: Partial<Pick<MessageTemplate, 'waTemplateName' | 'waStatus' | 'bodyEn' | 'bodyTa'>>) =>
    api.put(`/notifications/templates/${key}`, data),
  testTemplate: (key: string, to: string) => api.post<{ messageId: string }>(`/notifications/templates/${key}/test`, { to }),
};
