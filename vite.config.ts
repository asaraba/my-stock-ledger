import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const MARKET_PROXY_CONFIG = {
  '/api/yahoo': {
    target: 'https://query1.finance.yahoo.com',
    changeOrigin: true,
    rewrite: (path: string) => path.replace(/^\/api\/yahoo/, ''),
    headers: {
      'User-Agent': 'Mozilla/5.0',
    },
  },
  '/api/naver-ac': {
    target: 'https://ac.stock.naver.com',
    changeOrigin: true,
    rewrite: (path: string) => path.replace(/^\/api\/naver-ac/, ''),
    headers: {
      'User-Agent': 'Mozilla/5.0',
    },
  },
  '/api/naver-api': {
    target: 'https://api.stock.naver.com',
    changeOrigin: true,
    rewrite: (path: string) => path.replace(/^\/api\/naver-api/, ''),
    headers: {
      'User-Agent': 'Mozilla/5.0',
    },
  },
  '/api/naver-poll': {
    target: 'https://polling.finance.naver.com',
    changeOrigin: true,
    rewrite: (path: string) => path.replace(/^\/api\/naver-poll/, ''),
    headers: {
      'User-Agent': 'Mozilla/5.0',
    },
  },
};

export default defineConfig({
  plugins: [react()],
  server: {
    proxy: MARKET_PROXY_CONFIG,
  },
  preview: {
    proxy: MARKET_PROXY_CONFIG,
  },
});
