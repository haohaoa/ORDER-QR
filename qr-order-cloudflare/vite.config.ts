import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

export default defineConfig(({ mode }) => {
  const isGas = mode === 'gas';
  return {
    plugins: [
      react(),
      tailwindcss(),
      ...(isGas ? [viteSingleFile({ removeViteModuleLoader: true })] : []),
    ],
    build: {
      outDir: isGas ? 'dist-gas' : 'dist',
      emptyOutDir: true,
      target: 'es2020',
      cssCodeSplit: false,
      assetsInlineLimit: 100000000,
    },
    server: {
      port: 5173,
      open: false,
    },
  };
});
