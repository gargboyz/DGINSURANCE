import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { fileURLToPath, URL } from 'node:url';

const buildVersion = `${new Date().toISOString()}-${randomUUID()}`;
const manifestPath = fileURLToPath(new URL('./public/version.json', import.meta.url));

// https://vitejs.dev/config/
export default defineConfig({
  define: {
    __APP_BUILD_VERSION__: JSON.stringify(buildVersion),
  },
  plugins: [
    react(),
    {
      name: 'generate-version-manifest',
      apply: 'build',
      async buildStart() {
        await writeFile(manifestPath, `${JSON.stringify({ version: buildVersion }, null, 2)}\n`);
      },
    },
  ],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  optimizeDeps: {
    exclude: ['lucide-react'],
  },
});
