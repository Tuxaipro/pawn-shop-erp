import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter } from 'react-router-dom';
import App from './App';
import { PwaUpdatePrompt } from './components/PwaUpdatePrompt';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ConfirmProvider } from './context/ConfirmContext';
import { ToastProvider } from './context/ToastContext';
import { useLiveUpdates } from './lib/liveUpdates';
import { setupPwa } from './lib/pwa';
import './fonts';
import './i18n';
import './index.css';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: 1, staleTime: 30_000 },
  },
});

setupPwa();

/** One live-update stream per signed-in staff user (refreshes screens when data changes). */
function LiveUpdates() {
  const { user } = useAuth();
  useLiveUpdates(user ? `${user.id}:${user.branchId ?? ''}` : null);
  return null;
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <AuthProvider>
          <LiveUpdates />
          <ConfirmProvider>
            <ToastProvider>
              <App />
            </ToastProvider>
          </ConfirmProvider>
        </AuthProvider>
        <PwaUpdatePrompt />
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>
);
