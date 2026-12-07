import { useTranslation } from 'react-i18next';
import { useAuth } from '../context/AuthContext';
import { useBranch } from '../context/BranchContext';

export function BranchSelector() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const { branches, branchId, setBranchId, currentBranch } = useBranch();

  if (!user || branches.length <= 1) return null;

  if (user.role !== 'SUPER_ADMIN') {
    return currentBranch ? <span className="rounded-[10px] border border-line-2 bg-white px-3 py-2 text-sm text-ink">{currentBranch.name}</span> : null;
  }

  return (
    <select
      aria-label={t('branch')}
      value={branchId}
      onChange={(e) => setBranchId(Number(e.target.value))}
      className="min-h-10 rounded-[10px] border border-line-2 bg-white px-2.5 text-sm text-ink"
    >
      {branches.map((b) => (
        <option key={b.id} value={b.id}>
          {b.name}
        </option>
      ))}
    </select>
  );
}
