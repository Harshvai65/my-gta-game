import { defineConfig } from 'vite';

export default defineConfig({
  base: '/my-gta-game/',
  server: {
    open: true,
    port: 5173
  }
});