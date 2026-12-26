import { readFileSync } from 'node:fs'
import { Resvg } from '@resvg/resvg-js'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Reuse the existing Qshift clock mark for the install icons.
function appIcons() {
  const svg = readFileSync(new URL('./public/favicon.svg', import.meta.url), 'utf8')
  const icons = [180, 192, 512, 'mask'].map(size => {
    const mask = size === 'mask'
    const source = mask ? svg.replace('viewBox="0 0 64 64"', 'viewBox="-8 -8 80 80"')
      .replace('width="64" height="64" rx="14"', 'x="-8" y="-8" width="80" height="80"') : svg
    const renderer = new Resvg(source, { fitTo: { mode: 'width', value: mask ? 512 : size } })
    return { fileName: 'qshift-' + size + '.png', source: renderer.render().asPng() }
  })
  return {
    name: 'qshift-icons',
    generateBundle() {
      for (const icon of icons) this.emitFile({ type: 'asset', ...icon })
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const icon = icons.find(item => req.url === '/' + item.fileName)
        if (!icon) return next()
        res.setHeader('Content-Type', 'image/png')
        res.end(icon.source)
      })
    },
  }
}
export default defineConfig({
  plugins: [react(), appIcons()],
  server: { fs: { allow: ['.', '../shared'] } },
})
