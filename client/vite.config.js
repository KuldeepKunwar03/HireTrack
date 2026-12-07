import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    // In development the API runs on :4000; the browser talks to /api on the same origin.
    proxy: { '/api': process.env.API_URL || 'http://localhost:4000' },
  },
});
