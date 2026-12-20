import path from 'path'
import fs from 'fs'
import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import { sentryVitePlugin } from "@sentry/vite-plugin"

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')

  const agentationPath = path.resolve(__dirname, '../node_modules/agentation')
  const hasAgentation = fs.existsSync(agentationPath)

  return {
    plugins: [
      react(),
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
