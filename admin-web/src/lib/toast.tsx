import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';

type Kind = 'success' | 'error' | 'info';
const Ctx = createContext<(m: string, k?: Kind) => void>(() => {});

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<{ id: number; m: string; k: Kind }[]>([]);
  const toast = useCallback((m: string, k: Kind = 'info') => {
    const id = Date.now() + Math.random();
    setItems((x) => [...x, { id, m, k }]);
    setTimeout(() => setItems((x) => x.filter((i) => i.id !== id)), 4000);
  }, []);
  return (
    <Ctx.Provider value={toast}>
      {children}
      <div className="fixed bottom-4 right-4 z-50 space-y-2" aria-live="polite">
        {items.map((i) => (
          <div
            key={i.id}
            className={`rounded-lg px-4 py-3 text-sm shadow-lg ring-1 ${i.k === 'error' ? 'bg-red-50 text-red-900 ring-red-200' : i.k === 'success' ? 'bg-emerald-50 text-emerald-900 ring-emerald-200' : 'bg-white text-zinc-900 ring-zinc-200'}`}
          >
            {i.m}
          </div>
        ))}
      </div>
    </Ctx.Provider>
  );
}

export const useToast = () => useContext(Ctx);
