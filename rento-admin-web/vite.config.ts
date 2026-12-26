import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => {
  const { RENTO_AUTH_URL, RENTO_ADMIN_URL } = loadEnv(
    mode,
    process.cwd(),
    'RENTO_',
  );
  const proxy = {
    '^/api/v1/admin/dealer-applications(?:[/?]|$)': {
      target: RENTO_ADMIN_URL || 'http://127.0.0.1:8081',
      changeOrigin: true,
    },
    '^/api/v1/auth/(admin/login|refresh|logout|me)$': {
      target: RENTO_AUTH_URL || 'http://127.0.0.1:8083',
      changeOrigin: true,
    },
  };
  return {
    plugins: [react()],
    server: { host: '127.0.0.1', port: 5173, strictPort: true, proxy },
    preview: { host: '127.0.0.1', port: 4173, strictPort: true, proxy },
  };
});
