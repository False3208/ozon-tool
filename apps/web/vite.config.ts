import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import { fileURLToPath } from 'node:url';
export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  plugins: [vue()],
  build: { outDir: '../../dist/web', emptyOutDir: true },
  server: {
    host: '127.0.0.1',
    port: 4781,
    strictPort: true,
    proxy: { '/api': 'http://127.0.0.1:4780', '/media': 'http://127.0.0.1:4780', '/pricing-tool': 'http://127.0.0.1:4780' },
  },
});
