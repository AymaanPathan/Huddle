import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// `npm run dev` talks to the backend on port 3000, or to the demo with
// BACKEND=http://localhost:3100.
export default defineConfig({
  plugins: [react()],
  server: { proxy: { '/api': process.env.BACKEND ?? 'http://localhost:3000' } },
});
