import { defineConfig, loadEnv } from 'vite'

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  // Local work only: sends the form requests to the Iradable API on this computer.
  const proxy = { '/public/graphql': env.IRADABLE_API || 'http://localhost:31000' }
  return { preview: { port: 31010, proxy }, server: { port: 31010, proxy } }
})
