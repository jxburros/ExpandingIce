import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { viteSingleFile } from 'vite-plugin-singlefile'
import fs from 'node:fs'

// `npm run build`        -> dist/ : installable PWA (host anywhere static)
// `npm run build:single` -> dist-single/index.html : one self-contained file
export default defineConfig(({ mode }) => ({
  base: './',
  plugins: [react(), ...(mode === 'single' ? [viteSingleFile(), {
    name: 'strip-pwa-links',
    transformIndexHtml: (html: string) => html.replace(/<link rel="(manifest|icon)"[^>]*>\n/g, ''),
    // Some hosts reject a literal U+FFFD in the page; libraries use it in strings, so write it as an escape.
    closeBundle() {
      const f = 'dist-single/index.html'
      if (fs.existsSync(f)) fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replaceAll('\uFFFD', '\\uFFFD'))
    },
  }] : [])],
  define: { __SINGLE__: JSON.stringify(mode === 'single') },
  build: { outDir: mode === 'single' ? 'dist-single' : 'dist', chunkSizeWarningLimit: 4000 },
}))
