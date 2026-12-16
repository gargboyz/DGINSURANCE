import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { fileURLToPath, URL } from 'node:url';

const buildTimestamp = Date.now();
const buildVersion = `${new Date(buildTimestamp).toISOString()}-${randomUUID()}`;
const manifestPath = fileURLToPath(new URL('./public/version.json', import.meta.url));

// https://vitejs.dev/config/
export default defineConfig({
  define: {
    __APP_BUILD_VERSION__: JSON.stringify(buildVersion),
    __APP_BUILD_TIMESTAMP__: JSON.stringify(buildTimestamp),
  },
  plugins: [
    react(),
    {
      name: 'generate-version-manifest',
      apply: 'build',
      async buildStart() {
        await writeFile(manifestPath, `${JSON.stringify({ version: buildVersion, builtAt: buildTimestamp }, null, 2)}\n`);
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
