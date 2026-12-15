import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// The family page, on its own port. It gets its data from the backend
// (`npm run dev` or `npm run demo` in the backend folder), on port 3000.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    strictPort: true,
    proxy: { '/api': process.env.BACKEND ?? 'http://localhost:3000' },
  },
});
