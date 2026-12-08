import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { usePwa } from '../lib/pwa';

/** Bottom banner when a new deploy is installed: reload now or later. */
export function PwaUpdatePrompt() {
  const { t } = useTranslation('pwa');
  const { updateReady, applyUpdate } = usePwa();
  const [hidden, setHidden] = useState(false);
  if (!updateReady || hidden) return null;
  return (
    <div
      role="status"
      className="no-print fixed bottom-4 left-1/2 z-50 flex w-[min(92vw,420px)] -translate-x-1/2 items-center gap-3 rounded-xl bg-navy px-4 py-3 text-sm text-white shadow-lg"
    >
      <span className="flex-1">{t('update_ready')}</span>
      <button type="button" className="rounded-lg px-2 py-1 font-semibold text-[#C9D2E3] hover:text-white" onClick={() => setHidden(true)}>
        {t('later')}
      </button>
      <button type="button" className="rounded-lg bg-gold px-3 py-1.5 font-bold text-navy hover:bg-[#d9a838]" onClick={applyUpdate}>
        {t('reload')}
      </button>
    </div>
  );
}
