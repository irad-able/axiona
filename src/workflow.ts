/**
 * The six-step diagnostic intake from the AXIONA Hub advisor specification:
 * identify -> checklist -> recommend -> contact -> confirm -> dispatch.
 * Pure functions over plain state, so the whole conversation is testable
 * without a model or the DOM. The language model never gates a transition:
 * every step advances only on what the visitor literally wrote.
 */
import type { FormAnswers } from './advisor-text'
import { findService, latinDigits } from './intents'
import type { Lang } from './i18n'
import { CATEGORIES, categoryOfService, normalize, type Category, type CategoryItem } from './knowledge'

export type Step = 'identify' | 'checklist' | 'recommend' | 'contact' | 'confirm' | 'done'

export interface IntakeState {
  step: Step
  categoryId?: Category['id']
  overview?: string
  prepared: string[]
  missing: string[]
  extra?: string
  fullName?: string
  workEmail?: string
  phone?: string
  phoneSkipped?: boolean
  organization?: string
  focusArea?: string
  sent: boolean
}

export const createIntake = (): IntakeState => ({ step: 'identify', prepared: [], missing: [], sent: false })

export const categoryById = (id: Category['id'] | undefined): Category | undefined => CATEGORIES.find((c) => c.id === id)
export const categoryOf = (state: IntakeState): Category | undefined => categoryById(state.categoryId)

/** Folds form answers the visitor stated into the intake state. */
export function applyAnswersToIntake(state: IntakeState, answers: FormAnswers): void {
  for (const key of ['fullName', 'workEmail', 'phone', 'organization', 'focusArea'] as const) {
    const value = answers[key]?.trim()
    if (value) state[key] = value
  }
  const brief = answers.projectBrief?.trim()
  if (brief && (!state.overview || brief.length > state.overview.length)) state.overview = brief
}

const norm = (text: string): string => normalize(latinDigits(text).replace(/\S+@\S+/gu, ' '))

export function findCategory(text: string): Category | undefined {
  const service = findService(text)
  if (service) {
    const mapped = categoryOfService(service.name.en)
    if (mapped) return mapped
  }
  const t = norm(text)
  // Specific categories first; the generic word "event" is checked last.
  for (const id of ['digital', 'marketing', 'training', 'project', 'events'] as const) {
    const category = categoryById(id)!
    if (category.match.some((m) => t.includes(normalize(m)))) return category
  }
  return undefined
}

/** The checklist item whose name or keywords the visitor mentioned, longest match first. */
export function explainItem(text: string): CategoryItem | undefined {
  const t = norm(text)
  let best: { item: CategoryItem; length: number } | undefined
  for (const category of CATEGORIES) {
    for (const item of category.items) {
      for (const phrase of [item.name.en, item.name.fr, item.name.ar, ...item.match]) {
        const p = normalize(phrase)
        if (p.length >= 4 && t.includes(p) && (!best || p.length > best.length)) best = { item, length: p.length }
      }
    }
  }
  return best?.item
}

const PREP = /\b(prepared|ready|already done|already prepared|i have|we have|done)\b|جاهز|مجهز|عندي|لدي|pret|prepare|deja fait|aucun manque/u
const MISS = /\b(missing|not ready|not prepared|not yet|incomplete|still missing|still need|need)\b|غير جاهز|لم اجهز|ناقص|ما زال|يحتاج|manquant|manque|pas pret|pas encore/u

interface Marker { at: number; kind: 'prepared' | 'missing' }

const markers = (t: string): Marker[] => {
  const missing: Marker[] = []
  for (const m of t.matchAll(new RegExp(MISS, 'gu'))) missing.push({ at: m.index, kind: 'missing' })
  const found: Marker[] = [...missing]
  for (const m of t.matchAll(new RegExp(PREP, 'gu'))) {
    // "not ready" / "pas prêt" also matches the bare prepared word — the missing marker started first wins.
    if (missing.some((x) => m.index >= x.at && m.index - x.at <= 15)) continue
    found.push({ at: m.index, kind: 'prepared' })
  }
  return found.sort((a, b) => a.at - b.at)
}

const numbersIn = (segment: string, count: number): number[] =>
  [...segment.matchAll(/\d+/gu)].map((m) => Number(m[0])).filter((n) => n >= 1 && n <= count)

/**
 * Reads a checklist answer: numbered ("prepared: 1,3"), "all/none", or item names.
 * Returns item ids in checklist order, or null when nothing recognisable was said.
 * Items the visitor did not mention count as missing when they named some as
 * prepared — and as prepared when they only named some as missing.
 */
export function parseChecklist(text: string, category: Category): { prepared: string[]; missing: string[] } | null {
  const t = norm(text)
  const ids = category.items.map((i) => i.id)
  if (/(all|everything|each item).{0,30}(prepared|ready|done)|all (are )?(prepared|ready|done)|tout est (pret|prepare)|tous les elements sont prets|كل شيء جاهز|كلها جاهزه|جميعها جاهزه/u.test(t)) {
    return { prepared: ids, missing: [] }
  }
  if (/^(none|nothing|no items?|none prepared|no|rien|aucun|non|لا شيء|ولا شيء|لم اجهز شيئا|ما عندي شيء|لا يوجد شيء)[.!؟?]?$/u.test(t.trim())) {
    return { prepared: [], missing: ids }
  }

  const marks = markers(t)

  // Numbers first: the segment under a marker belongs to that side.
  const preparedNums = new Set<number>()
  const missingNums = new Set<number>()
  if (/\d/u.test(t)) {
    const bounds = [0, ...marks.map((m) => m.at), t.length]
    for (let i = 0; i + 1 < bounds.length; i++) {
      const segment = t.slice(bounds[i], bounds[i + 1])
      // Numbers before the first marker belong to it ("2 is missing"), unless it reads as a heading ("1,3. Missing: 2").
      const kind = i === 0 ? (marks[0] && !/[.:]\s*$/u.test(segment) ? marks[0].kind : 'prepared') : marks[i - 1]!.kind
      for (const n of numbersIn(segment, ids.length)) (kind === 'prepared' ? preparedNums : missingNums).add(n)
    }
    // A number listed on both sides stays missing only when explicitly said so last; prepared wins ties in the first segment.
    if (preparedNums.size || missingNums.size) {
      const prepared = ids.filter((_, i) => preparedNums.has(i + 1))
      const missing = ids.filter((_, i) => missingNums.has(i + 1) && !preparedNums.has(i + 1))
      const rest = ids.filter((id) => !prepared.includes(id) && !missing.includes(id))
      // Only missing items were named: everything else counts as prepared.
      return prepared.length ? { prepared, missing: [...missing, ...rest] } : { prepared: rest, missing }
    }
  }

  // Names: polarity comes from the marker in the item's own clause
  // ("sponsoring is missing"), inheriting from a neighbouring clause when it has none.
  const clauses: Array<{ start: number; kind: 'prepared' | 'missing' | null }> = []
  {
    let start = 0
    const push = (end: number): void => {
      const clause = t.slice(start, end)
      const hasMarks = markers(clause)
      clauses.push({ start, kind: hasMarks.some((m) => m.kind === 'missing') ? 'missing' : hasMarks.length ? 'prepared' : null })
      start = end + 1
    }
    for (const m of t.matchAll(/[,;،\n]/gu)) push(m.index)
    push(t.length)
  }
  const clauseKind = (pos: number): 'prepared' | 'missing' => {
    let index = clauses.findIndex((c, i) => pos >= c.start && (i === clauses.length - 1 || pos < clauses[i + 1]!.start))
    if (index === -1) index = clauses.length - 1
    for (let d = 0; d < clauses.length; d++) {
      if (clauses[index - d]?.kind) return clauses[index - d]!.kind!
      if (clauses[index + d]?.kind) return clauses[index + d]!.kind!
    }
    return 'prepared'
  }
  const prepared: string[] = []
  const missing: string[] = []
  for (const item of category.items) {
    let pos = -1
    for (const phrase of [item.name.en, item.name.fr, item.name.ar, ...item.match]) {
      const at = t.indexOf(normalize(phrase))
      if (at !== -1 && (pos === -1 || at < pos)) pos = at
    }
    if (pos === -1) continue
    ;(clauseKind(pos) === 'prepared' ? prepared : missing).push(item.id)
  }
  if (!prepared.length && !missing.length) return null
  const rest = ids.filter((id) => !prepared.includes(id) && !missing.includes(id))
  return prepared.length ? { prepared, missing: [...missing, ...rest] } : { prepared: rest, missing }
}

export type Decision = 'yes' | 'no' | null

/** Explicit agreement only: "maybe", "ok later" and silence are not consent. */
export function parseDecision(text: string): Decision {
  const t = norm(text).trim().replace(/[.!؟?]+$/u, '').trim()
  // Deferred answers are neither yes nor no. (\b does not bracket Arabic words, so they stand apart.)
  if (/\b(later|plus tard)\b|لاحقا/u.test(t)) return null
  if (/^(no|non|not yet|pas encore)\b/u.test(t) || /^(لا|كلا|ليس الان)$/u.test(t)) return 'no'
  if (/^(yes|oui|yeah|yep|y|confirm|confirmed|confirme|send|send it|agree|agreed|approved?|ok|okay)\b/u.test(t)) return 'yes'
  if (/^(نعم|موافق|اوافق|ارسل|ارسله|تاكيد|اؤكد|اكد|حسنا)$/u.test(t)) return 'yes'
  if (/\b(send it|please send|confirmed|confirme)\b/u.test(t) && t.split(/\s+/u).length <= 6) return 'yes'
  if (/ارسل|موافق|اوافق/u.test(t) && t.split(/\s+/u).length <= 6) return 'yes'
  return null
}

export const isSkip = (text: string): boolean =>
  /\b(skip|pass|later)\b|تخطي|تخط|لاحقا|بدون|passez|sautez|plus tard/u.test(norm(text)) || parseDecision(text) === 'no'

export const isAddRequest = (text: string): boolean =>
  /\b(add|also|in addition)\b|اضافه|اضف|ايضا|ضيف|ajouter|ajout/u.test(norm(text))

export const isCorrection = (text: string): boolean => PREP.test(norm(text)) || MISS.test(norm(text))

/** Whether a correction says an item is ready or missing; negation wins over the bare word. */
export function correctionKind(text: string): 'prepared' | 'missing' | null {
  const t = norm(text)
  if (/\bnot ready\b|\bnot prepared\b|\bmissing\b|\bincomplete\b|غير جاهز|ناقص|لم اجهز|manquant|manque|pas pret/u.test(t)) return 'missing'
  if (PREP.test(t)) return 'prepared'
  return null
}

export type ContactField = 'fullName' | 'workEmail' | 'phone'

export const missingContactField = (state: IntakeState): ContactField | undefined => {
  if (!state.fullName) return 'fullName'
  if (!state.workEmail) return 'workEmail'
  if (!state.phone && !state.phoneSkipped) return 'phone'
  return undefined
}

const join = (lang: Lang, parts: string[]): string => parts.join(lang === 'ar' ? '، ' : ', ')

const itemNames = (state: IntakeState, lang: Lang, key: 'prepared' | 'missing'): string => {
  const category = categoryOf(state)
  if (!category) return ''
  return join(lang, category.items.filter((i) => state[key].includes(i.id)).map((i) => i.name[lang]))
}

const L = {
  noneYet: { en: 'None yet', fr: 'Aucun pour le moment', ar: 'لا شيء بعد' },
  noneNeeded: { en: 'None — nothing missing', fr: 'Aucun — rien ne manque', ar: 'لا شيء — لا ينقص شيء' },
  service: { en: 'Service', fr: 'Service', ar: 'الخدمة' },
  overview: { en: 'Your request', fr: 'Votre demande', ar: 'طلبكم' },
  prepared: { en: 'Already prepared', fr: 'Déjà préparés', ar: 'الجاهز مسبقًا' },
  missing: { en: 'Missing — AXIONA services needed', fr: 'Manquants — services AXIONA nécessaires', ar: 'الناقص — خدمات AXIONA المطلوبة' },
  extra: { en: 'Additional requirements', fr: 'Exigences supplémentaires', ar: 'متطلبات إضافية' },
  name: { en: 'Full name', fr: 'Nom complet', ar: 'الاسم واللقب' },
  email: { en: 'Email', fr: 'E-mail', ar: 'البريد الإلكتروني' },
  phone: { en: 'Phone', fr: 'Téléphone', ar: 'الهاتف' },
  organization: { en: 'Organization', fr: 'Organisation', ar: 'المؤسسة' },
} as const

/** The confirmed Brief Snapshot: the text shown to the visitor and carried by the email. */
export function buildSnapshot(state: IntakeState, lang: Lang): string {
  const category = categoryOf(state)
  const lines: string[] = []
  if (category) lines.push(`- ${L.service[lang]}: ${category.name[lang]}`)
  if (state.overview) lines.push(`- ${L.overview[lang]}: ${state.overview}`)
  lines.push(`- ${L.prepared[lang]}: ${itemNames(state, lang, 'prepared') || L.noneYet[lang]}`)
  lines.push(`- ${L.missing[lang]}: ${state.missing.length ? itemNames(state, lang, 'missing') : L.noneNeeded[lang]}`)
  if (state.extra) lines.push(`- ${L.extra[lang]}: ${state.extra}`)
  if (state.fullName) lines.push(`- ${L.name[lang]}: ${state.fullName}`)
  if (state.workEmail) lines.push(`- ${L.email[lang]}: ${state.workEmail}`)
  if (state.phone) lines.push(`- ${L.phone[lang]}: ${state.phone}`)
  if (state.organization) lines.push(`- ${L.organization[lang]}: ${state.organization}`)
  return lines.join('\n')
}

/** Labelled entries for the outgoing email body. */
export function snapshotEntries(state: IntakeState, lang: Lang): Array<readonly [string, string]> {
  const category = categoryOf(state)
  const entries: Array<readonly [string, string]> = []
  if (state.fullName) entries.push([L.name[lang], state.fullName])
  if (state.workEmail) entries.push([L.email[lang], state.workEmail])
  if (state.phone) entries.push([L.phone[lang], state.phone])
  if (state.organization) entries.push([L.organization[lang], state.organization])
  if (category) entries.push([L.service[lang], category.name[lang]])
  if (state.overview) entries.push([L.overview[lang], state.overview])
  entries.push([L.prepared[lang], itemNames(state, lang, 'prepared') || L.noneYet[lang]])
  entries.push([L.missing[lang], state.missing.length ? itemNames(state, lang, 'missing') : L.noneNeeded[lang]])
  if (state.extra) entries.push([L.extra[lang], state.extra])
  return entries
}

/** Facts the visitor actually stated, used to check model replies against invented numbers. */
export const knownFacts = (state: IntakeState): string =>
  [state.overview, state.fullName, state.workEmail, state.phone, state.organization, state.extra,
    ...CATEGORIES.flatMap((c) => c.items.map((i) => `${i.name.en} ${i.name.fr} ${i.name.ar}`))].filter(Boolean).join('\n')

const T = {
  welcome: {
    en: 'Welcome to AXIONA Hub. I will help you clarify your request in a few steps, then send a summary to our team once you confirm it.\n\nWhich service do you need?\n1. Event Organization & Management\n2. Project Studies & Business Creation\n3. Marketing, Advertising & Branding\n4. Digital Solutions (Websites & Apps)\n5. Training & Incubation\n\nTell me the type of service and a few words about your project or event, its field, and — if you know them — the wilaya/location, capacity (for an event) and approximate date.',
    fr: 'Bienvenue chez AXIONA Hub. Je vais vous aider à clarifier votre demande en quelques étapes, puis envoyer un résumé à notre équipe après votre confirmation.\n\nDe quel service avez-vous besoin ?\n1. Organisation & gestion d’événements\n2. Études de projets & création d’entreprise\n3. Marketing, publicité & identité visuelle\n4. Solutions digitales (sites web & applications)\n5. Formation & incubation\n\nIndiquez-moi le type de service et quelques mots sur votre projet ou événement, son domaine, et — si vous les connaissez — la wilaya/le lieu, la capacité (pour un événement) et la date approximative.',
    ar: 'مرحبًا بكم في AXIONA Hub. سأساعدكم على توضيح طلبكم في خطوات قليلة، ثم أرسل ملخصًا إلى فريقنا بعد تأكيدكم.\n\nما الخدمة التي تحتاجونها؟\n1. تنظيم وإدارة الفعاليات\n2. دراسات المشاريع وتأسيس المؤسسات\n3. التسويق والإشهار والهوية البصرية\n4. الحلول الرقمية (المواقع والتطبيقات)\n5. التدريب والاحتضان\n\nأخبروني بنوع الخدمة وبضع كلمات عن مشروعكم أو فعاليتكم ومجالها، وإن عرفتموها: الولاية/الموقع، الطاقة الاستيعابية (إن كانت فعالية)، والموعد التقريبي.',
  },
  identifyKnown: {
    en: 'Thank you. To complete the picture: what is the name or main idea of your project/event, its field, and the missing basics — wilaya/location, capacity if it is an event, and approximate date or duration? You can also reply "skip" to go straight to the checklist.',
    fr: 'Merci. Pour compléter : quel est le nom ou l’idée principale de votre projet/événement, son domaine, et les éléments manquants — wilaya/lieu, capacité s’il s’agit d’un événement, et date ou durée approximative ? Vous pouvez aussi répondre « passer » pour aller directement à la checklist.',
    ar: 'شكرًا لكم. لإكمال الصورة: ما اسم مشروعكم/فعاليتكم أو فكرتها الرئيسية ومجالها، وما التفاصيل الناقصة — الولاية/الموقع، الطاقة الاستيعابية إن كانت فعالية، والموعد أو المدة التقريبية؟ يمكنكم أيضًا الرد بـ«تخطي» للانتقال مباشرة إلى قائمة الملفات.',
  },
  checklistIntro: {
    en: 'Here is the checklist for this service — only this list applies to your request. Which of these have you ALREADY prepared, and which are still MISSING? Reply with the numbers, for example: "prepared: 1, 3" (the rest will count as missing), or "all prepared" / "none".',
    fr: 'Voici la checklist de ce service — seule cette liste concerne votre demande. Lesquels avez-vous DÉJÀ préparés, et lesquels manquent encore ? Répondez avec les numéros, par exemple : « préparés : 1, 3 » (le reste comptera comme manquant), ou « tout est prêt » / « aucun ».',
    ar: 'إليكم قائمة الملفات الخاصة بهذه الخدمة — هذه القائمة فقط تخص طلبكم. أيٌّ منها قد أعددتموه مسبقًا وأيٌّ منها لا يزال ناقصًا؟ ردوا بالأرقام، مثلًا: «جاهز: 1، 3» (والباقي سيُحسب ناقصًا)، أو «كل شيء جاهز» / «لا شيء».',
  },
  recommendHead: {
    en: 'Based on your answers, you currently need the following AXIONA services:',
    fr: 'D’après vos réponses, vous avez actuellement besoin des services AXIONA suivants :',
    ar: 'بناءً على إجابتكم، أنت بحاجة حاليًا إلى الخدمات التالية:',
  },
  recommendNone: {
    en: 'Excellent — everything on the checklist is already prepared, so you do not need additional AXIONA services for these items.',
    fr: 'Excellent — tout est déjà préparé, vous n’avez donc besoin d’aucun service AXIONA supplémentaire pour ces éléments.',
    ar: 'ممتاز — كل ملفات القائمة جاهزة مسبقًا، فلا تحتاجون إلى خدمات إضافية من AXIONA لهذه النقاط.',
  },
  recommendPraised: {
    en: 'Thank you for clarifying what is done.',
    fr: 'Merci de préciser ce qui est déjà fait.',
    ar: 'شكرًا لكم على توضيح ما أنجزتموه.',
  },
  recommendAsk: {
    en: 'Do you agree with this list, or would you like to add anything? You can also correct an item (for example: "2 is actually ready").',
    fr: 'Êtes-vous d’accord avec cette liste, ou souhaitez-vous ajouter quelque chose ? Vous pouvez aussi corriger un élément (par exemple : « le 2 est en fait prêt »).',
    ar: 'هل توافقون على هذه القائمة أم تودون إضافة شيء آخر؟ يمكنكم أيضًا تصحيح نقطة (مثلًا: «الرقم 2 جاهز في الواقع»).',
  },
  snapshotHead: {
    en: 'Here is the final summary (Brief Snapshot) of your request:',
    fr: 'Voici le résumé final (Brief Snapshot) de votre demande :',
    ar: 'إليكم الملخص النهائي لطلبكم:',
  },
  confirmQuestion: {
    en: 'Do you confirm these details so I can send this summary directly to the AXIONA team to follow up with you?',
    fr: 'Confirmez-vous ces détails afin que je puisse envoyer ce résumé directement à l’équipe AXIONA pour vous recontacter ?',
    ar: 'هل توافق على هذه التفاصيل لإرسالها مباشرة إلى فريق AXIONA للتواصل معك؟',
  },
  confirmRepeat: {
    en: 'Please reply "yes" to confirm and send it to the AXIONA team, or "no" if you would like to change something first.',
    fr: 'Veuillez répondre « oui » pour confirmer et l’envoyer à l’équipe AXIONA, ou « non » pour d’abord modifier quelque chose.',
    ar: 'يرجى الرد بـ«نعم» للتأكيد والإرسال إلى فريق AXIONA، أو بـ«لا» إن أردتم تغيير شيء أولًا.',
  },
  done: {
    en: 'Thank you — your email app should now open with the confirmed summary addressed to the AXIONA team. Press Send there to complete the delivery; if nothing opened, please email the summary to contact@axiona-hub.com.',
    fr: 'Merci — votre application e-mail devrait s’ouvrir avec le résumé confirmé adressé à l’équipe AXIONA. Appuyez sur Envoyer pour terminer l’envoi ; si rien ne s’est ouvert, envoyez le résumé à contact@axiona-hub.com.',
    ar: 'شكرًا لكم — يجب أن يُفتح تطبيق بريدكم الآن مع الملخص المؤكد موجهًا إلى فريق AXIONA. اضغطوا «إرسال» هناك لإتمام الوصول؛ وإن لم يُفتح شيء، يرجى إرسال الملخص إلى contact@axiona-hub.com.',
  },
  alreadySent: {
    en: 'This summary was already prepared for sending above — please press Send in your email app to complete it.',
    fr: 'Ce résumé est déjà prêt à être envoyé ci-dessus — appuyez sur Envoyer dans votre application e-mail pour terminer.',
    ar: 'هذا الملخص جاهز أصلًا للإرسال أعلاه — اضغطوا «إرسال» في تطبيق بريدكم لإتمامه.',
  },
  changeAsk: {
    en: 'No problem — tell me what you would like to change or add, and I will update the list.',
    fr: 'Pas de souci — dites-moi ce que vous souhaitez changer ou ajouter, et je mettrai la liste à jour.',
    ar: 'لا بأس — أخبروني بما تودون تغييره أو إضافته وسأحدّث القائمة.',
  },
} as const

const numbered = (category: Category, lang: Lang): string =>
  category.items.map((item, i) => `${i + 1}. ${item.name[lang]}`).join('\n')

export function identifyText(state: IntakeState, lang: Lang): string {
  return state.categoryId ? T.identifyKnown[lang] : T.welcome[lang]
}

export function checklistText(state: IntakeState, lang: Lang): string {
  const category = categoryOf(state)
  if (!category) return T.welcome[lang]
  return `${category.name[lang]} — ${category.desc[lang]}\n\n${numbered(category, lang)}\n\n${T.checklistIntro[lang]}`
}

export function recommendText(state: IntakeState, lang: Lang): string {
  const parts: string[] = []
  const preparedNames = itemNames(state, lang, 'prepared')
  if (preparedNames) parts.push(`${T.recommendPraised[lang]} (${preparedNames})`)
  if (state.missing.length) {
    const missingNames = (categoryOf(state)?.items ?? []).filter((i) => state.missing.includes(i.id)).map((i) => i.name[lang])
    parts.push(`${T.recommendHead[lang]}\n${missingNames.map((n, i) => `${i + 1}. ${n}`).join('\n')}`)
  } else {
    parts.push(T.recommendNone[lang])
  }
  if (state.extra) parts.push(`- ${L.extra[lang]}: ${state.extra}`)
  parts.push(T.recommendAsk[lang])
  return parts.join('\n\n')
}

const CONTACT_ASK: Record<ContactField, Record<Lang, string>> = {
  fullName: { en: 'What is your full name (first and last name)?', fr: 'Quel est votre nom complet (prénom et nom) ?', ar: 'ما اسمكم ولقبكم؟' },
  workEmail: { en: 'What is your email address?', fr: 'Quelle est votre adresse e-mail ?', ar: 'ما هو بريدكم الإلكتروني؟' },
  phone: { en: 'And your phone number? It is optional — reply "skip" if you prefer not to share it.', fr: 'Et votre numéro de téléphone ? C’est facultatif — répondez « passer » si vous préférez ne pas le partager.', ar: 'ورقم هاتفكم؟ إنه اختياري — ردوا بـ«تخطي» إن فضلتم عدم مشاركته.' },
}

export function contactText(field: ContactField, lang: Lang): string {
  return CONTACT_ASK[field][lang]
}

export function confirmText(state: IntakeState, lang: Lang): string {
  return `${T.snapshotHead[lang]}\n\n${buildSnapshot(state, lang)}\n\n${T.confirmQuestion[lang]}`
}

export const doneText = (lang: Lang): string => T.done[lang]
export const alreadySentText = (lang: Lang): string => T.alreadySent[lang]
export const confirmRepeatText = (lang: Lang): string => T.confirmRepeat[lang]
export const changeAskText = (lang: Lang): string => T.changeAsk[lang]

/** The prompt that belongs to the current step, used to resume after an interruption. */
export function stepPrompt(state: IntakeState, lang: Lang): string {
  switch (state.step) {
    case 'identify': return identifyText(state, lang)
    case 'checklist': return checklistText(state, lang)
    case 'recommend': return recommendText(state, lang)
    case 'contact': { const f = missingContactField(state); return f ? contactText(f, lang) : confirmText(state, lang) }
    case 'confirm': return T.confirmRepeat[lang]
    case 'done': return T.done[lang]
  }
}
