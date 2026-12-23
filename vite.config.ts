import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  root: 'src/web',
  plugins: [react(), tailwindcss()],
  build: { outDir: '../../dist/web', emptyOutDir: true },
  // changeOrigin false keeps Host = localhost:5180 so the SEC-7 Origin check matches (Vite 8 rewrites it otherwise).
  // 5180, not Vite's default 5173: another local app (water station) uses 5173. strictPort fails loudly on a clash.
  server: {
    port: 5180,
    strictPort: true,
    // Same PORT as the API (.env or shell), so moving it off a busy 3000 works in dev too.
    proxy: {
      '/api': {
        target: `http://localhost:${loadEnv('', '.', 'PORT').PORT || 3000}`,
        changeOrigin: false,
      },
    },
  },
});
