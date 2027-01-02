import { describe, expect, it } from 'vitest'
import { createAdvisorSession } from '../src/ai-advisor'
import { CATEGORIES, SERVICES, categoryOfService } from '../src/knowledge'
import {
  buildSnapshot, categoryById, createIntake, findCategory, parseChecklist, parseDecision, type IntakeState,
} from '../src/workflow'

const events = categoryById('events')!
const project = categoryById('project')!

describe('knowledge base', () => {
  it('has the five specification categories and their 28 checklist items', () => {
    expect(CATEGORIES.map((c) => c.id)).toEqual(['events', 'project', 'marketing', 'digital', 'training'])
    expect(CATEGORIES.map((c) => c.items.length)).toEqual([7, 6, 5, 5, 5])
    const ids = CATEGORIES.flatMap((c) => c.items.map((i) => i.id))
    expect(new Set(ids).size).toBe(28)
    for (const c of CATEGORIES) for (const item of c.items) {
      expect(item.name.en && item.name.fr && item.name.ar, item.id).toBeTruthy()
      expect(item.desc.en && item.desc.fr && item.desc.ar, item.id).toBeTruthy()
    }
  })
  it('maps every site service under exactly one category', () => {
    for (const s of SERVICES) {
      const mapped = CATEGORIES.filter((c) => c.services.includes(s.name.en))
      expect(mapped, s.name.en).toHaveLength(1)
      expect(categoryOfService(s.name.en)?.id).toBe(mapped[0]!.id)
    }
  })
})

describe('category detection', () => {
  it.each([
    ['We want to organize a conference in Oran', 'events'],
    ['نريد تنظيم معرض في الجزائر', 'events'],
    ['I need a website for my shop', 'digital'],
    ['أحتاج موقعًا إلكترونيًا لمحلي', 'digital'],
    ['J’ai besoin d’une étude de faisabilité', 'project'],
    ['أريد دراسة جدوى لمشروعي', 'project'],
    ['We need branding and a logo', 'marketing'],
    ['أريد تدريبًا لفريقي', 'training'],
  ])('%s -> %s', (text, id) => expect(findCategory(text)?.id).toBe(id))
})

describe('checklist parsing', () => {
  it('reads numbered prepared items and counts the rest as missing', () => {
    const p = parseChecklist('prepared: 1, 3', events)!
    expect(p.prepared).toEqual(['fiche-technique', 'sponsoring'])
    expect(p.missing).toEqual(['agenda', 'registration', 'marketing-plan', 'financial-plan', 'logistics'])
  })
  it('reads an explicit missing list and counts the rest as prepared', () => {
    const p = parseChecklist('missing: 2, 4', events)!
    expect(p.missing).toEqual(['agenda', 'registration'])
    expect(p.prepared).toContain('fiche-technique')
  })
  it('reads all and none in three languages', () => {
    expect(parseChecklist('all prepared', events)?.missing).toEqual([])
    expect(parseChecklist('tout est prêt', events)?.prepared).toHaveLength(7)
    expect(parseChecklist('كل شيء جاهز', events)?.missing).toEqual([])
    expect(parseChecklist('none', project)?.missing).toHaveLength(6)
    expect(parseChecklist('لا شيء', project)?.prepared).toEqual([])
  })
  it('reads Arabic-Indic numbers and French markers', () => {
    expect(parseChecklist('جاهز: ١، ٣', events)?.prepared).toEqual(['fiche-technique', 'sponsoring'])
    expect(parseChecklist('préparés : 1, 2 ; manquants : 3', events)?.missing).toContain('sponsoring')
  })
  it('reads named items in both languages', () => {
    const p = parseChecklist('I have the agenda and the budget, sponsoring is missing', events)!
    expect(p.prepared).toEqual(expect.arrayContaining(['agenda', 'financial-plan']))
    expect(p.missing).toContain('sponsoring')
    const ar = parseChecklist('عندي البرنامج جاهز، والرعاية ناقصة', events)!
    expect(ar.prepared).toContain('agenda')
    expect(ar.missing).toContain('sponsoring')
  })
  it('returns null when nothing recognisable was said', () => {
    expect(parseChecklist('hello there', events)).toBeNull()
    expect(parseChecklist('maybe later', events)).toBeNull()
  })
})

describe('confirmation parsing', () => {
  it.each(['yes', 'Yes', 'confirmed', 'send it', 'نعم', 'موافق', 'أرسل', 'oui', 'confirmé'])('%s is yes', (t) => expect(parseDecision(t)).toBe('yes'))
  it.each(['no', 'non', 'لا'])('%s is no', (t) => expect(parseDecision(t)).toBe('no'))
  it.each(['maybe', 'ok later', 'we will see', 'perhaps yes'])('%s is not consent', (t) => expect(parseDecision(t)).toBeNull())
})

describe('brief snapshot', () => {
  it('lists category, overview, prepared, missing and contact in the visitor language', () => {
    const state: IntakeState = {
      ...createIntake(), step: 'confirm', categoryId: 'events', overview: 'Conference in Oran for 200 people',
      prepared: ['agenda'], missing: ['sponsoring'], fullName: 'Sara Haddad', workEmail: 'sara@acme.dz',
    }
    const snap = buildSnapshot(state, 'en')
    expect(snap).toContain('Event Organization & Management')
    expect(snap).toContain('Conference in Oran for 200 people')
    expect(snap).toContain('Programme & Agenda')
    expect(snap).toContain('Funding & Sponsorship File (Sponsoring)')
    expect(snap).toContain('Sara Haddad')
    expect(buildSnapshot(state, 'ar')).toContain('البرنامج وجدول الأعمال')
  })
})

describe('conversation without a model (Arabic)', () => {
  it('runs all six steps and dispatches only after explicit confirmation', async () => {
    const sent: string[] = []
    const s = createAdvisorSession({ fill: () => ['x'], dispatch: (snapshot) => { sent.push(snapshot) } })
    const say = (t: string) => s.send(t, () => {})
    expect(await say('نريد تنظيم مؤتمر في وهران ل 200 شخص')).toContain('البطاقة التقنية')
    expect(await say('جاهز: ١، ٢')).toContain('بناءً على إجابتكم')
    expect(await say('موافق')).toContain('اسمكم')
    expect(await say('كريم بن علي')).toContain('بريدكم')
    expect(await say('karim@acme.dz')).toContain('اختياري')
    const snapshotReply = await say('تخطي')
    expect(snapshotReply).toContain('karim@acme.dz')
    expect(snapshotReply).toContain('هل توافق على هذه التفاصيل لإرسالها مباشرة إلى فريق AXIONA')
    expect(sent).toEqual([])
    expect(await say('ربما')).not.toContain('contact@axiona-hub.com')
    expect(sent).toEqual([])
    expect(await say('أرسل')).toContain('contact@axiona-hub.com')
    expect(sent).toHaveLength(1)
    expect(sent[0]).toContain('كريم بن علي')
    expect(await say('نعم')).toContain('جاهز أصلًا')
    expect(sent).toHaveLength(1)
  })
})
