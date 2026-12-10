import { resolve } from 'node:path'
import { defineConfig } from 'vite'

// Two pages: the homepage (index.html) and the 3D viewer (viewer.html)
export default defineConfig({
  base: './',   // relative links, so the site works in a subfolder (GitHub Pages) or at the top of a domain
  build: {
    rolldownOptions: {
      input: {
        home: resolve(import.meta.dirname, 'index.html'),
        viewer: resolve(import.meta.dirname, 'viewer.html'),
      },
    },
  },
})
