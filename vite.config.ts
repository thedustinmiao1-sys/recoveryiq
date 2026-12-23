import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  base: './',
  plugins: [react()],
  // Three pages: the full v4 app (index.html), last check (check.html) and Recovery desk (desk.html).
  build: { rolldownOptions: { input: ['index.html', 'check.html', 'desk.html'] } },
})
