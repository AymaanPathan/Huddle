import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// The family page, on its own port. It gets its data from the backend
// (`npm run dev` or `npm run demo` in the backend folder), on port 3000.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5180,
    strictPort: true,
    // Practice calls are WebSockets.
    proxy: { '/api': { target: process.env.BACKEND ?? 'http://localhost:3000', ws: true } },
  },
});
