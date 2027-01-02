import { describe, expect, it } from 'vitest'
import { createAdvisorSession } from '../src/ai-advisor'
import { groundedAnswers, isSafeReply, parseToolCall, visibleReplyText } from '../src/advisor-text'
import { answerFromSite, detectLang, extractDetails } from '../src/intents'
import { matchOption } from '../src/form-model'
import { SERVICES } from '../src/knowledge'

const ask = (q: string) => answerFromSite(q, detectLang(q, 'en'))

describe('site facts', () => {
  it.each([
    ['What services do you offer?', 'Conferences & Forums'], ['Where are you located?', 'Tlemcen'],
    ['What are your opening hours?', '9:00-18:00'], ['How can I contact you?', '+213 555 123 456'],
    ['How much does a conference cost?', "can't quote"], ['Are you available on 5 May?', "can't check"],
    ['How does your process work?', 'four steps'], ['Do you organise trade fairs?', 'Exhibitions & Trade Fairs'],
    ['Quels services proposez-vous ?', 'Conférences'], ['Où êtes-vous situés ?', 'Tlemcen'], ['Quels sont vos tarifs ?', 'tarifs'],
    ['ما هي خدماتكم؟', 'المؤتمرات'], ['أين مقركم؟', 'تلمسان'], ['كم سعر تنظيم مؤتمر؟', 'الأسعار'],
    ['bonjour', 'Bonjour'], ['مرحبا', 'مرحبا'],
  ])('%s', (q, expected) => expect(ask(q)).toContain(expected))
  it('leaves unknown questions alone', () => expect(ask('What is the capital of France?')).toBeNull())
})

describe('details', () => {
  it('reads name, email, organization and project', () => {
    const d = extractDetails('My name is Sara Haddad and my email is sara@acme.dz. I work at Acme Group. We want to organize a conference for 200 people.', null)
    expect(d).toMatchObject({ fullName: 'Sara Haddad', workEmail: 'sara@acme.dz', organization: 'Acme Group', focusArea: 'Conferences & Forums' })
    expect(d.projectBrief).toBe('We want to organize a conference for 200 people.')
  })
  it('reads French and Arabic', () => {
    expect(extractDetails("Je m'appelle Karim Benali", null).fullName).toBe('Karim Benali')
    expect(extractDetails('اسمي كريم بن علي', null).fullName).toBe('كريم بن علي')
    expect(extractDetails('نريد تنظيم مؤتمر في وهران', null).focusArea).toBe('Conferences & Forums')
  })
  it('does not invent', () => {
    for (const q of ['I am looking for information', 'I want to know your prices', 'What services do you offer?', 'hello']) expect(extractDetails(q, null)).toEqual({})
    expect(extractDetails('no', 'fullName')).toEqual({})
    expect(extractDetails("j'ai une question", null).focusArea).toBeUndefined()
  })
  it('every service name maps to exactly one form choice', () => {
    const options = SERVICES.map((s, i) => ({ id: s.name.en, label: s.name.en, value: s.name.en, position: i }))
    for (const s of SERVICES) expect(matchOption(s.name.en, options)?.id).toBe(s.name.en)
  })
})

describe('model output checks', () => {
  it('rejects invented facts and loops, accepts site facts', () => {
    expect(isSafeReply('It costs 5000 DZD.', 'price', 'en')).toBe(false)
    expect(isSafeReply('Write to sales@axiona.com', 'x', 'en')).toBe(false)
    expect(isSafeReply('Sure thing.', 'x', 'ar')).toBe(false)
    expect(isSafeReply('again and again the same words '.repeat(4), 'x', 'en')).toBe(false)
    expect(isSafeReply('Call +213 555 123 456.', 'x', 'en')).toBe(true)
  })
  it('strips reasoning and reads tool calls', () => {
    expect(visibleReplyText('hmm</think>Hello', false)).toBe('Hello')
    expect(visibleReplyText('Hi <tool_c')).toBe('Hi ')
    expect(parseToolCall('<tool_call><function=fill_request_form><parameter=fullName>A B</parameter></function></tool_call>')).toEqual({ fullName: 'A B' })
    expect(groundedAnswers({ fullName: 'John Doe', workEmail: 'a@b.co' }, 'mail a@b.co')).toEqual({ workEmail: 'a@b.co' })
  })
})

describe('conversation without a model', () => {
  it('runs the six-step diagnostic flow and dispatches once, only after confirmation', async () => {
    const filled: Record<string, string> = {}
    const sent: string[] = []
    let done = 0
    const s = createAdvisorSession({
      fill: (a) => { Object.assign(filled, a); return Object.keys(a) },
      onFormComplete: () => done++,
      dispatch: (snapshot) => { sent.push(snapshot) },
    })
    const say = (t: string) => s.send(t, () => {})
    // Step 1-2: identify the service, then its checklist only.
    expect(await say('We want to organize a product launch in Oran for 200 people')).toContain('Technical Fiche')
    // Step 3: recommend only the missing items.
    const recommend = await say('prepared: 1, 2')
    expect(recommend).toContain('Based on your answers, you currently need')
    expect(recommend).toContain('Sponsorship')
    expect(await say('maybe')).toContain('reply "yes"')
    // Step 4: contact details, phone optional.
    expect(await say('yes')).toContain('full name')
    expect(await say('Sara Haddad')).toContain('email address')
    expect(await say('sara@acme.dz')).toContain('optional')
    // Step 5: Brief Snapshot and confirmation question; nothing sent yet.
    const snapshot = await say('skip')
    expect(snapshot).toContain('Sara Haddad')
    expect(snapshot).toContain('Do you confirm these details')
    expect(sent).toEqual([])
    expect(await say('perhaps')).toContain('reply "yes" to confirm')
    expect(sent).toEqual([])
    // Step 6: explicit confirmation dispatches exactly once.
    expect(await say('yes')).toContain('email app')
    expect(sent).toHaveLength(1)
    expect(sent[0]).toContain('Sara Haddad')
    expect(sent[0]).toContain('Missing — AXIONA services needed')
    expect(await say('yes')).toContain('already prepared for sending')
    expect(sent).toHaveLength(1)
    expect(filled).toMatchObject({ fullName: 'Sara Haddad', workEmail: 'sara@acme.dz', focusArea: 'Product Launches & Inaugurations' })
    expect(filled.projectBrief).toContain('We want to organize a product launch in Oran')
    expect(done).toBe(1)
  })
  it('keeps contact details given early and skips asking for them again', async () => {
    const s = createAdvisorSession({ fill: () => ['x'] })
    const say = (t: string) => s.send(t, () => {})
    await say('My name is Sara Haddad, my email is sara@acme.dz. We want to organize a conference for 200 people')
    await say('all prepared')
    const reply = await say('yes')
    expect(reply).toContain('phone number')
    expect(reply).not.toContain('full name')
  })
})
