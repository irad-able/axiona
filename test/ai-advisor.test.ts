import assert from 'node:assert/strict'
import { test } from 'node:test'

import { formAnswersSchema, hasRepetitionLoop, isModelCached, looksLikeReasoning, parseToolCall, SYSTEM_PROMPT, visibleReplyText } from '../src/ai-advisor.ts'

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

test('model cache check is false where the Cache API is unavailable (Node)', async () => {
  assert.equal(await isModelCached('Mike0021/Ternary-Bonsai-2-2B-text-ONNX', 'q2f16'), false)
})

test('form answers: every field optional, unknown keys rejected by shape', () => {
  assert.deepEqual(formAnswersSchema.parse({}), {})
  assert.deepEqual(formAnswersSchema.parse({ fullName: 'Karim Benali' }), { fullName: 'Karim Benali' })
  assert.equal(formAnswersSchema.safeParse({ fullName: 42 }).success, false)
})

const xmlCall = `<tool_call>
<function=fill_request_form>
<parameter=fullName>
Karim Benali
</parameter>
<parameter=workEmail>karim@acme.dz</parameter>
<parameter=focusArea>Conferences & Forums</parameter>
</function>
</tool_call>`

test('the Qwen XML tool call Bonsai emits is parsed into form answers', () => {
  assert.deepEqual(parseToolCall(`Sure, filling it now. ${xmlCall}`), {
    fullName: 'Karim Benali',
    workEmail: 'karim@acme.dz',
    focusArea: 'Conferences & Forums',
  })
  assert.equal(parseToolCall('No tool call here.'), null)
  assert.equal(parseToolCall(xmlCall.replace('fill_request_form', 'other_tool')), null)
  // The JSON fence dialect is parsed too (provider-parsed calls normally fire execute instead).
  assert.deepEqual(
    parseToolCall('<tool_call>{"name":"fill_request_form","arguments":{"workEmail":"karim@acme.dz","fullName":42}}</tool_call>'),
    { workEmail: 'karim@acme.dz' },
  )
  // Browser-AI provider emits tool calls as a ```tool_call fenced JSON block.
  assert.deepEqual(
    parseToolCall('```tool_call\n{"name":"fill_request_form","arguments":{"workEmail":"karim@acme.dz","projectBrief":"conference"}}\n```'),
    { workEmail: 'karim@acme.dz', projectBrief: 'conference' },
  )
})

test('tool fences never reach the visible reply, even mid-stream', () => {
  assert.equal(visibleReplyText(`Done. ${xmlCall} Anything else?`, false), 'Done.  Anything else?')
  // Unclosed fence (still streaming): everything from the fence on is hidden.
  assert.equal(visibleReplyText('Working… <tool_call><function=fill'), 'Working… ')
  // A fence split across chunks: the partial tag is held back until it resolves.
  assert.equal(visibleReplyText('Hello <tool_c'), 'Hello ')
  assert.equal(visibleReplyText('Hello <tool_c', false), 'Hello <tool_c')
  // Reasoning is hidden the same way: closed blocks removed, unclosed ones cut, partial tags held back.
  assert.equal(visibleReplyText('<think>secret plan</think>Final answer.', false), 'Final answer.')
  assert.equal(visibleReplyText('Working <think>still thinking'), 'Working ')
  assert.equal(visibleReplyText('Hello <thi'), 'Hello ')
  // Prompt-primed reasoning (no opening tag, as Bonsai emits): everything through the stray </think> is dropped.
  assert.equal(visibleReplyText('steps 1-2-3</think>\n\nFinal answer here.', false), '\n\nFinal answer here.')
  // Plain-text "Thinking Process:" preamble: hidden until a final-answer marker, then only that segment shows.
  assert.equal(visibleReplyText('Thinking Process:\n1. step one'), '')
  assert.equal(visibleReplyText('Thinking Process:\n1. step one\n\n**Final Answer:** 10 seats per row', false), '**Final Answer:** 10 seats per row')
  // Degenerate small-model loop guard: code fences end the reply, a repeated substantive line ends it too.
  assert.equal(visibleReplyText('Intro sentence here.\n```python\nprint("loop")\n```\nmore code follows', false), 'Intro sentence here.\n')
  assert.equal(visibleReplyText('First line here.\nSecond line here.\nFirst line here.\nThird line.', false), 'First line here.\nSecond line here.')
  // Intra-line phrase loops (the small model repeating one phrase mid-sentence) are detected and truncated.
  const looping = "Start here now. what is the answer to the question what is the answer to the question what is the answer to the question end."
  assert.equal(hasRepetitionLoop(looping), true)
  assert.equal(hasRepetitionLoop('We offer conferences and exhibitions in Tlemcen. How many guests do you expect?'), false)
  assert.equal(visibleReplyText(looping, false), 'Start here now. what is the answer to the question what is the answer to the question ')
  // Unfinished primed reasoning (no closing tag, token budget spent) must never reach the visitor.
  const leaked = 'labeled as "100% correct" (as per your instructions).\nLet\'s refine the solution to be sure.'
  assert.equal(looksLikeReasoning(leaked), true)
  assert.equal(visibleReplyText(leaked, false), '')
  assert.equal(looksLikeReasoning("Let's plan your conference - how many guests do you expect?"), false)
})
