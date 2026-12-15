import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      // Centralized Subscription & Licensing Server (MongoDB Atlas + TypeScript)
      '/api/admin': {
        target: 'http://127.0.0.1:4001',
        changeOrigin: true,
      },
      '/api/v1': {
        target: 'http://127.0.0.1:4001',
        changeOrigin: true,
      },
      // Existing Shop Backup / Sync Server (local operational sync & scheduled email backups)
      '/api': {
        target: 'http://127.0.0.1:3001',
        changeOrigin: true,
      },
    },
  },
})
