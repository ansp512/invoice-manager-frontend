import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';

// Two apps from one codebase:
//   live (default): talks to the Spring Boot backend at VITE_API_URL, which is required.
//   demo (--mode demo): runs entirely in the browser; a backend URL is refused.
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '.', 'VITE_'); // '.' = this folder, where npm runs
  if (mode === 'demo' && env.VITE_API_URL) {
    throw new Error('Demo builds must not point at a backend: remove VITE_API_URL from the environment / .env.demo*.');
  }
  if (mode !== 'demo' && mode !== 'test' && !env.VITE_API_URL) {
    throw new Error(
      `VITE_API_URL is required in "${mode}" mode. Set it (e.g. in .env.development.local), ` +
        'or use the demo: npm run dev:demo / npm run build:demo.',
    );
  }
  return {
    plugins: [react(), tailwindcss()],
    // Static files copied as-is: only the demo gets the sample invoices (served at /samples/...).
    publicDir: mode === 'demo' ? 'demo-public' : 'public',
  };
});
