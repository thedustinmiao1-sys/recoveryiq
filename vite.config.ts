import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  base: './',
  plugins: [react()],
  // Two pages: the full v4 app (index.html) and the last check MVP (check.html).
  build: { rolldownOptions: { input: ['index.html', 'check.html'] } },
})
