import { defineConfig, loadEnv } from 'vite'

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  // Stands in for the hosted /_iradable/graphql route, so the same code runs locally and live.
  const proxy = {
    '/_iradable/graphql': {
      changeOrigin: true,
      // The local API only trusts its own app origins.
      headers: { origin: env.IRADABLE_ORIGIN || 'http://localhost:31003', 'sec-fetch-site': 'same-site' },
      rewrite: () => '/graphql',
      target: env.IRADABLE_API || 'http://localhost:31000',
    },
  }
  return { preview: { port: 31010, proxy }, server: { port: 31010, proxy } }
})
