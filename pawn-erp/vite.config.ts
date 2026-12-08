import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

/** Stamps a build id into dist/sw.js so every deploy is a new service-worker version. */
function serviceWorkerVersion(): Plugin {
  let outDir = 'dist';
  return {
    name: 'sw-build-id',
    apply: 'build',
    configResolved(c) {
      outDir = resolve(c.root, c.build.outDir);
    },
    closeBundle() {
      const file = resolve(outDir, 'sw.js');
      if (!existsSync(file)) return;
      const id = Date.now().toString(36);
      writeFileSync(file, readFileSync(file, 'utf8').replace(/__BUILD_ID__/g, id));
    },
  };
}

const isWindows = process.platform === 'win32';

export default defineConfig({
  plugins: [react(), tailwindcss(), serviceWorkerVersion()],
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) return;

          if (id.includes('react-dom') || id.includes('/react/') || id.includes('react-router')) {
            return 'vendor-react';
          }
          if (id.includes('@tanstack/react-query')) return 'vendor-query';
          if (id.includes('i18next') || id.includes('react-i18next')) return 'vendor-i18n';
          if (id.includes('qrcode.react')) return 'vendor-qrcode';
        },
      },
    },
  },
  server: {
    port: 5174,
    // Never drift to 5175: that is the admin app, and shop links (sign-in, sub-domains) name 5174.
    strictPort: true,
    // Shop sub-domains in development: http://<shop>.localhost:5174 (browsers resolve *.localhost).
    allowedHosts: ['.localhost'],
    watch: isWindows ? { usePolling: true, interval: 1000 } : undefined,
    proxy: {
      '/api': {
        target: 'http://localhost:3002',
        changeOrigin: true,
        // Passes the browser's host on as X-Forwarded-Host (the API reads it when TRUST_PROXY is set).
        xfwd: true,
      },
    },
  },
});
