import { describe, expect, it, vi } from 'vitest'

// Scripted stand-ins: they check which model is asked and when, not the quality of real replies.
const gate = vi.hoisted(() => ({ openMain: () => {}, terminated: [] as string[], failMain: false }))
vi.mock('ai', () => ({
  extractReasoningMiddleware: () => ({}), isStepCount: () => ({}), tool: (t: unknown) => t,
  wrapLanguageModel: ({ model }: any) => model,
  streamText: ({ model }: any) => ({
    textStream: (async function* () {
      if (gate.failMain && model.name === 'large') throw new Error('boom')
      yield `reply from the ${model.name} model`
    })(),
  }),
}))
vi.mock('@browser-ai/core', () => ({ doesBrowserSupportBrowserAI: () => false }))
vi.mock('@browser-ai/transformers-js', () => ({
  doesBrowserSupportTransformersJS: () => true,
  transformersJS: (id: string, { worker }: any) => {
    const name = id.includes('SmolLM') ? 'small' : 'large'
    worker.name = name
    return {
      name,
      availability: async () => 'downloadable',
      createSessionWithProgress: () => name === 'small' ? Promise.resolve() : new Promise<void>((r) => { gate.openMain = r }),
    }
  },
}))
vi.stubGlobal('Worker', class { name = ''; terminate() { gate.terminated.push(this.name) } })
const { createAdvisorSession } = await import('../src/ai-advisor')

const start = async () => {
  gate.terminated = []
  const s = createAdvisorSession({ fill: () => [] })
  const loading = s.loadModel(() => {})
  await new Promise((r) => setTimeout(r, 30))
  return { say: (t: string) => s.send(t, () => {}), loading }
}

describe('small to large handoff', () => {
  it('uses the small model first, then only the large one', async () => {
    const { say, loading } = await start()
    // The workflow answers itself; the model only steps in for open questions.
    expect(await say('hello')).toContain('Welcome to AXIONA Hub')
    expect(await say('Could this suit a charity?')).toContain('reply from the small model')
    expect(await say('Where are you located?')).toContain('Tlemcen')
    expect(await say('bonjour')).toContain('Bonjour !')
    gate.openMain(); await loading
    // Drive the deterministic flow to the end, then ask an open question there.
    await say('We want to organize a product launch in Oran for 200 people')
    await say('all prepared')
    await say('yes')
    await say('Sara Haddad')
    await say('sara@acme.dz')
    await say('skip')
    await say('yes')
    expect(await say('Could this suit a charity?')).toBe('reply from the large model')
    expect(gate.terminated).toEqual(['small'])
  })
  it('keeps the small model if the large one fails to answer', async () => {
    const { say, loading } = await start()
    gate.openMain(); await loading
    gate.failMain = true
    await say('Could this suit a charity?')
    expect(await say('Could this suit a school?')).toContain('reply from the small model')
    gate.failMain = false
  })
})
