import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'
import { pwaManifest } from './src/pwa/manifest.js'

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'notification-worker.js',
      injectRegister: 'auto',
      registerType: 'prompt',
      manifest: pwaManifest,
      injectManifest: {
        globPatterns: ['**/*.{css,html,ico,js,png,svg,webmanifest,webp,woff2}'],
        globIgnores: ['**/notification-worker.js'],
      },
      devOptions: {
        enabled: true,
        type: 'module',
        navigateFallback: '/index.html',
      },
    }),
  ],
  server: {
    proxy: {
      '/api': process.env.VITE_API_PROXY_TARGET || 'http://localhost:3000',
    },
  },
})
