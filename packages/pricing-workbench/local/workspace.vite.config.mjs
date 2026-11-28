import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../', import.meta.url));
export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  base: '/pricing-tool/',
  publicDir: root + 'public',
  resolve: { alias: { '@': root } },
  define: { __PRICING_LOCAL__: 'true' },
  plugins: [react()],
  build: { outDir: root + '../../dist/pricing-tool', emptyOutDir: true },
});
