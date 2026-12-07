import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { customersApi } from '../../api/customers';
import { useAuth } from '../../context/AuthContext';

/**
 * Masked Aadhaar (XXXX XXXX 1234). Owners and branch managers can show the full number
 * for KYC checks; each view is recorded in the audit log, and it hides again after 30 s.
 */
export function AadhaarReveal({ customerId, masked }: { customerId: number; masked: string }) {
  const { t } = useTranslation('customer');
  const { user } = useAuth();
  const [full, setFull] = useState<string | null>(null);
  const [error, setError] = useState('');
  const canView = user?.role === 'SUPER_ADMIN' || user?.role === 'BRANCH_MANAGER';

  if (!masked) return <>—</>;

  const reveal = async () => {
    const reason = window.prompt(t('aadhaar.reveal_reason'));
    if (!reason?.trim()) return;
    try {
      const r = await customersApi.revealAadhaar(customerId, reason.trim());
      setFull(r.aadhaarNo.replace(/(\d{4})(?=\d)/g, '$1 '));
      window.setTimeout(() => setFull(null), 30_000);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error');
    }
  };

  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <span className="font-mono">{full ?? masked}</span>
      {canView && !full && (
        <button type="button" onClick={() => void reveal()} className="text-xs font-medium text-zinc-600 underline">
          {t('aadhaar.show_full')}
        </button>
      )}
      {error && <span className="text-xs text-red-600">{error}</span>}
    </span>
  );
}
