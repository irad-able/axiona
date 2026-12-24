import assert from 'node:assert/strict'
import { test } from 'node:test'

import { formAnswersSchema, SYSTEM_PROMPT } from '../src/ai-advisor.ts'

test('the advisor system prompt grounds answers in AXIONA only', () => {
  assert.match(SYSTEM_PROMPT, /AXIONA Hub/)
  assert.match(SYSTEM_PROMPT, /contact@axiona-hub\.com/)
  assert.match(SYSTEM_PROMPT, /Outside this context|outside this context/)
  assert.match(SYSTEM_PROMPT, /Never invent/)
  assert.match(SYSTEM_PROMPT, /fill_request_form/)
  for (const service of ['Conferences & Forums', 'Exhibitions & Trade Fairs', 'Digital & AI Solutions']) {
    assert.ok(SYSTEM_PROMPT.includes(service), `prompt lists ${service}`)
  }
})

test('form answers: every field optional, unknown keys rejected by shape', () => {
  assert.deepEqual(formAnswersSchema.parse({}), {})
  assert.deepEqual(formAnswersSchema.parse({ fullName: 'Karim Benali' }), { fullName: 'Karim Benali' })
  assert.equal(formAnswersSchema.safeParse({ fullName: 42 }).success, false)
})
