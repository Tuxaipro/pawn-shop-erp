import { useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { loansApi } from '../../api/loans';
import { useBranch } from '../../context/BranchContext';
import { useToast } from '../../context/ToastContext';
import { resizeImage } from '../../lib/resizeImage';

/** Photo of a pledged item: thumbnail, and take/replace a photo (phone camera or file). */
export function ItemPhotoCell({
  loanId,
  itemId,
  photoUrl,
  canEdit,
}: {
  loanId: number;
  itemId: number;
  photoUrl: string | null;
  canEdit: boolean;
}) {
  const { t } = useTranslation('loan');
  const { branchId } = useBranch();
  const toast = useToast();
  const queryClient = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    try {
      await loansApi.uploadItemPhoto(loanId, itemId, branchId, await resizeImage(file));
      await queryClient.invalidateQueries({ queryKey: ['loans', branchId, loanId] });
      toast(t('detail.photo_saved'), 'success');
    } catch (e) {
      toast(e instanceof Error ? e.message : t('detail.photo_failed'), 'error');
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  };

  return (
    <div className="flex items-center gap-2">
      {photoUrl && (
        <a href={photoUrl} target="_blank" rel="noreferrer">
          <img src={photoUrl} alt="" className="h-10 w-10 rounded-md object-cover ring-1 ring-zinc-950/10" />
        </a>
      )}
      {canEdit && (
        <>
          <input
            ref={input}
            type="file"
            accept="image/*"
            capture="environment"
            className="hidden"
            onChange={(e) => void onFile(e.target.files?.[0])}
          />
          <button
            type="button"
            disabled={busy}
            onClick={() => input.current?.click()}
            className="text-xs font-medium text-zinc-600 underline hover:text-zinc-950 disabled:opacity-50"
          >
            {busy ? t('saving') : photoUrl ? t('detail.photo_replace') : t('detail.photo_add')}
          </button>
        </>
      )}
      {!photoUrl && !canEdit && <span className="text-zinc-400">—</span>}
    </div>
  );
}
