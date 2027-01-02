/** Deterministic understanding of visitor messages: language, site questions and form details. */
import type { FormAnswers } from './advisor-text'
import type { Lang } from './i18n'
import { CONTACT, SERVICES, listOf, normalize, type Service } from './knowledge'

export type Required = 'fullName' | 'workEmail' | 'phone' | 'projectBrief'

/** Arabic-Indic and Persian digits become Latin, so numbers and phones parse in any script. */
export const latinDigits = (text: string): string =>
  text.replace(/[\u0660-\u0669]/gu, (d) => String(d.charCodeAt(0) - 0x660)).replace(/[\u06f0-\u06f9]/gu, (d) => String(d.charCodeAt(0) - 0x6f0))

/** A phone number as the visitor wrote it: 9-15 digits, optionally grouped or international. */
export function findPhone(text: string): string | undefined {
  const t = latinDigits(text)
  for (const m of t.matchAll(/\+?\d[\d\s-]*/gu)) {
    const digits = m[0].replace(/\D/gu, '')
    // A date or capacity separates into short runs; a phone is one long run of digit groups.
    if (digits.length < 9 || digits.length > 15) continue
    return m[0].trim()
  }
  return undefined
}

export function detectLang(text: string, fallback: Lang): Lang {
  const t = normalize(text.replace(/\S+@\S+/gu, ''))
  if (/[\u0600-\u06ff]/u.test(t)) return 'ar'
  if (/\b(bonjour|salut|merci|je|nous|vous|vos|votre|quels?|quelles?|comment|pouvez|est|une|des|pour|avec|prix|tarifs?)\b/u.test(t)) return 'fr'
  if (/\b(hello|hi|the|we|you|your|what|how|is|are|do|can|my|our|need|want|thanks?)\b/u.test(t)) return 'en'
  return fallback
}

export const findService = (text: string): Service | undefined => {
  const t = normalize(text.replace(/\S+@\S+/gu, ''))
  return SERVICES.find((s) => s.match.test(t))
}

const isQuestion = (t: string): boolean =>
  /[?؟]/u.test(t) || /^(what|which|how|where|when|who|why|do |does |can |could |is |are |tell me|quels?|quelles?|comment|ou |quand|qui |est[- ]ce|avez|proposez|faites|ما |ماذا|كيف|اين|متي|هل|كم)/u.test(t)

type Topic = 'planning' | 'price' | 'availability' | 'hours' | 'location' | 'contact' | 'process' | 'events' | 'business' | 'services' | 'about' | 'greeting' | 'thanks'

/** Order matters: the most specific topics come first. `asks` topics only count inside a question. */
const TOPICS: Array<{ topic: Topic; asks?: boolean; match: RegExp }> = [
  { topic: 'price', match: /\b(prices?|pricing|how much|costs?|quotes?|fees?|budget\?|prix|tarifs?|combien|devis)\b|سعر|اسعار|تكلفه|بكم/u },
  // A bare "plan an event" names no event yet: ask which one instead of saving it as the brief.
  { topic: 'planning', match: /^(i (need|want|would like)( help)?( to)? )?(plan(ning)?|organi[sz](e|ing)) (a|an) (corporate )?event[.!]?$|^organiser un evenement( d.entreprise)?[.!]?$|^تنظيم فعاليه( لشركه)?[.!]?$/u },
  { topic: 'availability', asks: true, match: /\b(available|availability|free on|dates?|disponibles?|disponibilite)\b|متاح|موعد/u },
  { topic: 'hours', asks: true, match: /\b(hours|open|opening|horaires?|ouverts?|heures?)\b|ساعات|اوقات|مفتوح|دوام/u },
  { topic: 'location', asks: true, match: /\b(where|located|location|address|based|adresse|situe[es]?|ou etes|ou se trouve)\b|اين|عنوان|مقر/u },
  { topic: 'contact', asks: true, match: /\b(contact(er)?|phone|telephone|e-?mail|call|reach|joindre|appeler|coordonnees)\b|معلومات التواصل|تواصل معكم|اتصل|هاتف|رقمكم|بريدكم/u },
  { topic: 'process', asks: true, match: /\b(process|how do(es)? (you|it) work|steps|processus|etapes|comment (ca|vous) (marche|travaillez|fonctionne))\b|كيف تعمل|خطوات|مراحل/u },
  { topic: 'events', asks: true, match: /\b(events?|evenements?)\b|فعاليات/u },
  { topic: 'business', asks: true, match: /\b(business solutions|solutions business|solutions (d.|aux )?entreprises?)\b|حلول الاعمال/u },
  { topic: 'services', asks: true, match: /\b(services?|offer|what (can|do) you do|proposez|offrez)\b|خدمات|ماذا تقدم/u },
  { topic: 'about', asks: true, match: /\b(who are you|about (axiona|you)|what is axiona|qui etes|c.est quoi)\b|من انتم|ما هي اكسيونا/u },
  { topic: 'greeting', match: /^\s*(hi|hello|hey|good (morning|afternoon|evening)|bonjour|bonsoir|salut|salam|السلام عليكم|مرحبا|اهلا)[\s!.,]*$/u },
  { topic: 'thanks', match: /^\s*(thanks|thank you( very much)?|merci( beaucoup)?|شكرا( جزيلا)?)[\s!.,]*$/u },
]

// Isolates the phone number so Arabic text does not reverse its groups.
const PHONE_RTL = `\u2066${CONTACT.phone}\u2069`

const ANSWERS: Record<Exclude<Topic, 'events' | 'business' | 'services'>, Record<Lang, string>> = {
  planning: { en: 'Gladly. Which kind of event is it, for how many people, and roughly when?', fr: 'Avec plaisir. Quel type d’événement, pour combien de personnes et vers quelle date ?', ar: 'بكل سرور. ما نوع الفعالية، ولكم شخص، ومتى تقريباً؟' },
  price: { en: `Prices depend on the scope, so I can't quote them here. Send the request form or write to ${CONTACT.email}.`, fr: `Les tarifs dépendent du projet, je ne peux donc pas les indiquer ici. Envoyez le formulaire ou écrivez à ${CONTACT.email}.`, ar: `تعتمد الأسعار على نطاق المشروع، لذلك لا يمكنني تحديدها هنا. أرسل نموذج الطلب أو راسلنا على ${CONTACT.email}.` },
  availability: { en: `I can't check dates or availability. Please ask the team at ${CONTACT.email} or ${CONTACT.phone}.`, fr: `Je ne peux pas vérifier les dates ni les disponibilités. Contactez l'équipe à ${CONTACT.email} ou au ${CONTACT.phone}.`, ar: `لا يمكنني التحقق من المواعيد. يرجى التواصل مع الفريق على ${CONTACT.email} أو ${PHONE_RTL}.` },
  hours: { en: `We are available Monday to Sunday, ${CONTACT.hours}.`, fr: `Nous sommes disponibles du lundi au dimanche, de ${CONTACT.hours}.`, ar: `نحن متاحون من الاثنين إلى الأحد، ${CONTACT.hours}.` },
  location: { en: `AXIONA Hub is based in ${CONTACT.city}, Algeria.`, fr: `AXIONA Hub est basé à ${CONTACT.city}, en Algérie.`, ar: 'يقع AXIONA Hub في تلمسان، الجزائر.' },
  contact: { en: `You can reach us at ${CONTACT.email} or ${CONTACT.phone}, Monday to Sunday, ${CONTACT.hours}.`, fr: `Vous pouvez nous joindre à ${CONTACT.email} ou au ${CONTACT.phone}, du lundi au dimanche, ${CONTACT.hours}.`, ar: `يمكنكم التواصل معنا على ${CONTACT.email} أو ${PHONE_RTL}، من الاثنين إلى الأحد، ${CONTACT.hours}.` },
  process: { en: 'We work in four steps: Understand Your Need, Scope & Plan, Deliver & Coordinate, then Wrap Up & Follow Through.', fr: 'Nous travaillons en quatre étapes : comprendre votre besoin, cadrer et planifier, réaliser et coordonner, puis clôturer et assurer le suivi.', ar: 'نعمل على أربع مراحل: فهم احتياجكم، ثم التحديد والتخطيط، ثم التنفيذ والتنسيق، ثم الإنهاء والمتابعة.' },
  about: { en: `AXIONA Hub, in ${CONTACT.city}, Algeria, offers corporate events and business solutions. Ask me about either one.`, fr: `AXIONA Hub, à ${CONTACT.city} en Algérie, propose des événements d'entreprise et des solutions business. Interrogez-moi sur l'un ou l'autre.`, ar: 'يقدم AXIONA Hub في تلمسان بالجزائر فعاليات الشركات وحلول الأعمال. اسألني عن أي منهما.' },
  greeting: { en: 'Hello! Are you planning an event, or looking for a business solution?', fr: 'Bonjour ! Préparez-vous un événement ou cherchez-vous une solution business ?', ar: 'مرحباً! هل تخططون لفعالية أم تبحثون عن حل لأعمالكم؟' },
  thanks: { en: "You're welcome! Is there anything else about your project?", fr: 'Avec plaisir ! Autre chose au sujet de votre projet ?', ar: 'على الرحب والسعة! هل هناك شيء آخر بخصوص مشروعكم؟' },
}

/** A bare greeting or thanks: the one case where a model may word the reply instead of the fixed text. */
export const isSmallTalk = (text: string): boolean => {
  const t = normalize(text).trim()
  return TOPICS.some((x) => (x.topic === 'greeting' || x.topic === 'thanks') && x.match.test(t))
}

/** A reply built only from site facts, or null when the message is not a known question. */
export function answerFromSite(text: string, lang: Lang): string | null {
  const t = normalize(text.replace(/\S+@\S+/gu, '')).trim()
  const asking = isQuestion(t) || t.split(/\s+/u).length <= 3
  const topic = TOPICS.find((x) => (!x.asks || asking) && x.match.test(t))?.topic
  const service = findService(text)
  // "Do you organise conferences?" is about one service, not the whole list.
  if (service && asking && (!topic || topic === 'events' || topic === 'services')) {
    const name = service.name[lang]
    return { en: `Yes, AXIONA offers ${name}. Tell me about your project and I'll prepare the request form.`, fr: `Oui, AXIONA propose : ${name}. Décrivez-moi votre projet et je prépare le formulaire.`, ar: `نعم، تقدم AXIONA خدمة ${name}. حدثني عن مشروعكم وسأجهز نموذج الطلب.` }[lang]
  }
  if (!topic) return null
  if (topic === 'events') return { en: 'Our event services: ', fr: 'Nos services événementiels : ', ar: 'خدمات الفعاليات: ' }[lang] + `${listOf(lang, 'event')}.`
  if (topic === 'business') return { en: 'Our business solutions: ', fr: 'Nos solutions business : ', ar: 'حلول الأعمال: ' }[lang] + `${listOf(lang, 'business')}.`
  if (topic === 'services') return { en: `Events: ${listOf('en', 'event')}.\n\nBusiness solutions: ${listOf('en', 'business')}.`, fr: `Événements : ${listOf('fr', 'event')}.\n\nSolutions business : ${listOf('fr', 'business')}.`, ar: `الفعاليات: ${listOf('ar', 'event')}.\n\nحلول الأعمال: ${listOf('ar', 'business')}.` }[lang]
  return ANSWERS[topic][lang]
}

const NAME = String.raw`(\p{L}[\p{L}'’-]*(?: \p{L}[\p{L}'’-]*){0,3})`
const STOP = /^(and|et|my|mon|the|from|de|at|chez|i|je|we|nous|و.*)$/iu
const clip = (value: string): string => {
  const words = value.split(' ')
  const end = words.findIndex((w) => STOP.test(w))
  return words.slice(0, end === -1 ? words.length : end).join(' ')
}

/**
 * Pulls only what the visitor literally wrote. `expecting` is the item the advisor just asked for,
 * which lets a bare "Sara Haddad" be read as a name.
 */
export function extractDetails(text: string, expecting: Required | null): FormAnswers {
  const found: FormAnswers = {}
  const email = text.match(/[\p{L}\d._%+-]+@[\p{L}\d.-]+\.\p{L}{2,}/u)?.[0]
  if (email) found.workEmail = email
  const phone = findPhone(text)
  if (phone) found.phone = phone

  const named = text.match(new RegExp(String.raw`(?:[Mm]y name is|[Ii] am called|[Jj]e m['’]appelle|[Mm]on nom est|اسمي)\s+${NAME}`, 'u'))
    ?? text.match(new RegExp(String.raw`(?:\bI am|\bI'm|\bI’m|[Jj]e suis)\s+(\p{Lu}[\p{Ll}'’-]+(?: \p{Lu}[\p{L}'’-]+){1,2})`, 'u'))
  if (named) found.fullName = clip(named[1]!)
  else if (expecting === 'fullName' && !email && new RegExp(`^${NAME}[.!]?$`, 'u').test(text.trim())
    && !answerFromSite(text, 'en') && !findService(text) && !/^(yes|no|ok|okay|sure|oui|non|نعم|لا|stop|later)\b/iu.test(text.trim())) {
    found.fullName = text.trim().replace(/[.!]$/u, '')
  }

  const org = text.match(/(?:[Ii] work (?:at|for)|[Mm]y company is|[Oo]ur company is|[Jj]e travaille (?:chez|pour)|[Mm]a soci[ée]t[ée] est|أعمل في|شركتنا)\s+([^,.;،\n]{2,60})/u)
  if (org) found.organization = org[1]!.split(/\s+(?:and|et)\s+/u)[0]!.trim()

  const service = findService(text)
  const t = normalize(text)
  const wants = /\b(we|i)( am| are|'m|'re| would|'d)? (want|need|plan|planning|like|looking|organi[sz])|\b(organi[sz](e|ing)|nous (voulons|souhaitons|cherchons|preparons|organisons)|je (veux|souhaite|voudrais|cherche|prepare|organise))\b|نريد|اريد|نحتاج|نخطط|ننظم/u.test(t)
  const words = text.trim().split(/\s+/u).length
  const onlyAsking = isQuestion(t) || /\b(to know|savoir|information)\b/u.test(t)
  // Sentences that carry contact details do not belong in the brief.
  const vague = TOPICS.find((x) => x.topic === 'planning')!.match.test(t.trim())
  const brief = text.split(/(?<=[.!?؟])\s+/u).filter((s) => !/@|my name|je m['’]appelle|اسمي|[Ii] work (at|for)/u.test(s) && !findPhone(s)).join(' ').trim()
  if (brief && !vague && !onlyAsking && ((wants && words >= 4) || (service && words >= 4) || (expecting === 'projectBrief' && words >= 3))) {
    found.projectBrief = brief
  }
  if (service && (found.projectBrief || wants)) found.focusArea = service.name.en
  return found
}
