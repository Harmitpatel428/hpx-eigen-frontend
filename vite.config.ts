import path from 'path'
import fs from 'fs'
import { gzipSync } from 'zlib'
import { defineConfig, loadEnv, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import { sentryVitePlugin } from "@sentry/vite-plugin"

/**
 * What a visitor downloads before a page can show, in KB as sent (zipped), and what must not be part of it.
 * A build above a limit fails, here and on Vercel. Raise one only for a reason worth a slower start on a phone.
 */
const START = 'index.html', CRM = 'src/ProtectedApp.tsx', LATER = /@sentry|@react-pdf|recharts/
const LIMITS = [
  { page: 'the start of every page', from: [START], kb: 175, never: LATER },
  { page: 'Overview', from: [START, CRM], kb: 215, never: LATER },
  { page: 'Leads', from: [START, CRM, 'src/pages/LeadsPage.tsx'], kb: 320, never: LATER },
  { page: 'Documentation', from: [START, CRM, 'src/pages/DocumentationPage.tsx'], kb: 330, never: LATER },
  { page: 'Process', from: [START, CRM, 'src/pages/ProcessQueuePage.tsx'], kb: 260, never: LATER },
  { page: 'Invoices', from: [START, CRM, 'src/pages/InvoicesPage.tsx'], kb: 270, never: LATER },
]

const sizeLimits: Plugin = {
  name: 'size-limits',
  apply: 'build',
  generateBundle(_, bundle) {
    const problems = LIMITS.flatMap(({ page, from, kb, never }) => {
      const files = new Set<string>(), add = (file: string) => {
        const chunk = bundle[file]
        if (files.has(file) || chunk?.type !== 'chunk') return
        files.add(file)
        chunk.imports.forEach(add)
        chunk.viteMetadata?.importedCss.forEach((css) => files.add(css))
      }
      for (const source of from) {
        const entry = Object.values(bundle).find((c) => c.type === 'chunk' && c.facadeModuleId?.endsWith('/' + source))
        if (!entry) return [`${page}: ${source} is no longer a file of its own`]
        add(entry.fileName)
      }
      const all = [...files].map((f) => bundle[f]), size = Math.round(all.reduce((n, f) => n + gzipSync(f.type === 'chunk' ? f.code : f.source).length, 0) / 1024)
      const heavy = all.flatMap((f) => (f.type === 'chunk' ? f.moduleIds : [])).find((id) => never.test(id))
      if (process.env.SIZES) console.log(`${page}: ${size} of ${kb} KB in ${files.size} files`)
      return [...(size > kb ? [`${page}: ${size} KB, allowed ${kb}`] : []), ...(heavy ? [`${page}: loads ${heavy.split('node_modules/').pop()} at once`] : [])]
    })
    if (problems.length) this.error('Too much to download before a page shows:\n' + problems.join('\n'))
  },
}

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')

  const agentationPath = path.resolve(__dirname, '../node_modules/agentation')
  const hasAgentation = fs.existsSync(agentationPath)

  return {
    plugins: [
      react(),
      sizeLimits,
      // Only load Sentry plugin when auth token is present (skips upload warnings in CI)
      ...(env.SENTRY_AUTH_TOKEN
        ? [sentryVitePlugin({
            org: "hpx",
            project: "hpx-eigen-frontend",
            authToken: env.SENTRY_AUTH_TOKEN,
          })]
        : []),
    ],
    server: {
      host: '127.0.0.1',
    },
    resolve: {
      // agentation lives in the wrapper's node_modules, which has its own React; force one copy
      dedupe: ['react', 'react-dom'],
      alias: {
        agentation: hasAgentation ? agentationPath : path.resolve(__dirname, 'src/agentation-stub.ts'),
      },
    },
    build: {
      sourcemap: true,
      chunkSizeWarningLimit: 1600,
    },
  }
})
