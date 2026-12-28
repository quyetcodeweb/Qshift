import { readFileSync } from 'node:fs'
import { Resvg } from '@resvg/resvg-js'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Leave space around QQ for Android launchers that crop to a circle.
function appIcons() {
  const png = readFileSync(new URL('./public/qq-512.png', import.meta.url)).toString('base64')
  const icons = [96, 180, 192, 'mask'].map(size => {
    const mask = size === 'mask'
    const edge = mask ? 512 : size
    const inset = mask ? 48 : 0
    const source = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${edge}" height="${edge}" viewBox="0 0 512 512">
      <defs>
        <linearGradient id="sky" x2="1" y2="1"><stop stop-color="#7daffd"/><stop offset="1" stop-color="#7dffff"/></linearGradient>
        <clipPath id="safe"><circle cx="256" cy="256" r="208"/></clipPath>
      </defs>
      <rect width="512" height="512" fill="url(#sky)"/>
      <image xlink:href="data:image/png;base64,${png}" x="${inset}" y="${inset}" width="${512 - 2 * inset}" height="${512 - 2 * inset}" ${mask ? 'clip-path="url(#safe)"' : ''}/>
    </svg>`
    const renderer = new Resvg(source)
    return { fileName: 'qq-' + size + '.png', source: renderer.render().asPng() }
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
