import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { dictionary } from '../src/i18n'
import { answerFromSite, extractDetails } from '../src/intents'

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8')
const keys = [...html.matchAll(/data-i18n(?:-placeholder)?="([^"]+)"/g)].map((m) => m[1]!)

describe('translations', () => {
  it.each(['en', 'fr', 'ar'] as const)('%s covers every key on the page', (lang) => {
    expect(keys.filter((k) => !dictionary[lang][k])).toEqual([])
  })
  it('every suggested chat question gets an answer and is not saved as a project brief', () => {
    for (const lang of ['en', 'fr', 'ar'] as const) {
      for (const key of ['p.what-services-do-you-offer', 'p.plan-a-corporate-event', 'p.how-does-it-work', 'p.contact-details']) {
        const question = dictionary[lang][key]!
        expect(answerFromSite(question, lang), question).not.toBeNull()
        expect(extractDetails(question, null).projectBrief, question).toBeUndefined()
      }
    }
  })
})
