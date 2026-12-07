import { api } from './client';

export type ImportEntity = 'customers' | 'loans' | 'part_payments' | 'bank_deposits';
export type ImportStatus = 'staged' | 'loading' | 'loaded' | 'partly_loaded' | 'rolled_back';

export interface ImportBatch {
  id: number;
  branchId: number;
  branchName: string;
  source: string;
  entity: ImportEntity;
  fileName: string;
  status: ImportStatus;
  totalRows: number;
  validRows: number;
  errorRows: number;
  loadedRows: number;
  summary: Record<string, number> | null;
  createdOn: string;
  loadedOn: string | null;
  rolledBackOn: string | null;
}

export interface ImportRowItem {
  rowNo: number;
  status: 'valid' | 'error' | 'loaded' | 'rolled_back';
  errors: string[];
  raw: Record<string, string>;
  targetId: string | null;
}

export const importsApi = {
  templates: () => api.get<Array<{ entity: ImportEntity; columns: string[]; required: string[] }>>('/imports/templates'),
  downloadTemplate: (entity: ImportEntity) => api.download(`/imports/templates/${entity}.csv`, `import-${entity}.csv`),
  list: (page = 1) => api.get<{ items: ImportBatch[]; total: number }>(`/imports?page=${page}`),
  get: (id: number) => api.get<ImportBatch>(`/imports/${id}`),
  rows: (id: number, status?: string, page = 1) =>
    api.get<{ items: ImportRowItem[]; total: number; page: number; limit: number }>(
      `/imports/${id}/rows?page=${page}${status ? `&status=${status}` : ''}`
    ),
  upload: (entity: ImportEntity, branchId: number, file: File) => {
    const fd = new FormData();
    fd.append('entity', entity);
    fd.append('branchId', String(branchId));
    fd.append('file', file);
    return api.upload<ImportBatch>('/imports', fd);
  },
  downloadErrors: (id: number) => api.download(`/imports/${id}/errors.csv`, `import-${id}-errors.csv`),
  load: (id: number) => api.post<ImportBatch>(`/imports/${id}/load`, {}),
  rollback: (id: number) => api.post<ImportBatch>(`/imports/${id}/rollback`, {}),
  discard: (id: number) => api.delete<{ deleted: boolean }>(`/imports/${id}`),
};
