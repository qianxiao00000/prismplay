import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';

export default defineConfig({
  base: './',
  plugins: [react()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'src'),
      '@shared': path.resolve(__dirname, 'electron/shared'),
      'hls.js': path.resolve(__dirname, 'node_modules/hls.js/dist/hls.min.js'),
    },
  },
  build: {
    target: 'esnext',
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: false,
    chunkSizeWarningLimit: 900,
    rollupOptions: {
      output: {
        manualChunks: {
          'vendor-react': ['react', 'react-dom', 'react-router-dom'],
          'vendor-artplayer': ['artplayer'],
          'vendor-hls': ['hls.js'],
          'vendor-opencc': ['opencc-js/t2cn'],
        },
      },
    },
  },
  server: {
    port: 5173,
    strictPort: true,
  },
});
