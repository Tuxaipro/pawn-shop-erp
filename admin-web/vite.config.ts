import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5175,
    // Fixed: the shop app is on 5174, and admin links name 5175.
    strictPort: true,
    proxy: { '/v1': { target: 'http://localhost:3010', changeOrigin: true } },
  },
});
