import { defineConfig, loadEnv } from 'vite'
import vue from '@vitejs/plugin-vue'

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const target = env.MAHJONG_API_TARGET || 'http://127.0.0.1:8080'
  const proxy = {
    '/api': {
      target,
      changeOrigin: true,
      rewrite: (path) => path.replace(/^\/api(?=\/|$)/, ''),
    },
    '/mahjong/api': {
      target,
      changeOrigin: true,
      rewrite: (path) => path.replace(/^\/mahjong\/api(?=\/|$)/, ''),
    },
  }

  return {
    base: env.MAHJONG_BASE || '/',
    plugins: [vue()],
    server: { port: 5173, proxy },
    preview: { port: 4173, proxy },
  }
})
