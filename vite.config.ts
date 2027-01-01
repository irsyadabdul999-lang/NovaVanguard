import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

export default defineConfig({
  plugins: [react(), tailwindcss(), viteSingleFile({ removeViteModuleLoader: true })],
  server: { host: '0.0.0.0', port: 3000, allowedHosts: true },
  build: { target: 'es2022', chunkSizeWarningLimit: 8000 },
});
