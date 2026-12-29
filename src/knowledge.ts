/** The only facts the advisor may state. The prompt, the instant answers and the fallback form all read from here. */
import type { Lang } from './i18n'

type Text = Record<Lang, string>
export interface Service { group: 'event' | 'business'; name: Text; match: RegExp }

/** `match` runs on normalize()d text: lowercase, no accents, simplified Arabic letters. */
export const SERVICES: Service[] = [
  { group: 'event', name: { en: 'Conferences & Forums', fr: 'Conférences & forums', ar: 'المؤتمرات والمنتديات' }, match: /\b(conferences?|forums?|summits?|seminars?|seminaires?|congres|colloques?)\b|مؤتمر|منتدي|منتديات|ندوه/u },
  { group: 'event', name: { en: 'Exhibitions & Trade Fairs', fr: 'Expositions & salons professionnels', ar: 'المعارض التجارية' }, match: /\b(exhibitions?|trade ?(fairs?|shows?)|expos?|salons?|foires?)\b|معرض|معارض/u },
  { group: 'event', name: { en: 'Executive Workshops', fr: 'Ateliers pour dirigeants', ar: 'ورش العمل التنفيذية' }, match: /\b(workshops?|ateliers?)\b|ورش/u },
  { group: 'event', name: { en: 'Executive Networking', fr: 'Réseautage de dirigeants', ar: 'لقاءات التواصل التنفيذي' }, match: /\b(networking|reseautage)\b|تشبيك|التواصل التنفيذي/u },
  { group: 'event', name: { en: 'Team-Building', fr: 'Team-building', ar: 'بناء الفريق' }, match: /\bteam[ -]?building\b|cohesion d.equipe|بناء (الفريق|فريق|الفرق)/u },
  { group: 'event', name: { en: 'Product Launches & Inaugurations', fr: 'Lancements de produits & inaugurations', ar: 'إطلاق المنتجات والافتتاحات' }, match: /\b(launch(es)?|inaugurations?|lancements?)\b|اطلاق|تدشين|افتتاح/u },
  { group: 'business', name: { en: 'Project & Data Research', fr: 'Recherche projets & données', ar: 'بحوث المشاريع والبيانات' }, match: /\b(data research|project research|data analysis|etude de projet|analyse de donnees)\b|بيانات/u },
  { group: 'business', name: { en: 'Training & Capacity Building', fr: 'Formation & renforcement des capacités', ar: 'التدريب وبناء القدرات' }, match: /\b(training|capacity building|formations?)\b|تدريب|تكوين/u },
  { group: 'business', name: { en: 'Marketing & Brand Identity', fr: 'Marketing & identité de marque', ar: 'التسويق والهوية التجارية' }, match: /\b(marketing|brand(ing)?|logo|marque)\b|تسويق|الهويه/u },
  { group: 'business', name: { en: 'Digital & AI Solutions', fr: 'Solutions digitales & IA', ar: 'الحلول الرقمية والذكاء الاصطناعي' }, match: /\b(digital|websites?|web ?site|site web|mobile app|software|artificial intelligence|intelligence artificielle|ia)\b|(?<!\bj.)\bai\b(?! advisor)|رقمي|ذكاء الاصطناعي|ذكاء اصطناعي|موقع الكتروني/u },
  { group: 'business', name: { en: 'Business Consulting', fr: 'Conseil aux entreprises', ar: 'الاستشارات' }, match: /\b(consulting|consultancy|consultant|conseil)\b|استشار/u },
  { group: 'business', name: { en: 'Research & Strategy', fr: 'Études & stratégie', ar: 'البحوث والاستراتيجية' }, match: /\b(strategy|strategie|market (research|study)|etude de marche)\b|استراتيجي|دراسه السوق/u },
]

export const CONTACT = { email: 'contact@axiona-hub.com', phone: '+213 555 123 456', city: 'Tlemcen', hours: '9:00-18:00' }

export const listOf = (lang: Lang, group?: Service['group']): string =>
  SERVICES.filter((s) => !group || s.group === group).map((s) => s.name[lang]).join(lang === 'ar' ? '، ' : ', ')

/** Lowercase, strip accents and Arabic vowel marks, unify common Arabic letter variants. */
export const normalize = (text: string): string =>
  text.toLowerCase().replace(/[أإآ]/gu, 'ا').replace(/ة/gu, 'ه').replace(/ى/gu, 'ي')
    .normalize('NFD').replace(/[\u0300-\u036f\u064b-\u0652]/gu, '').replace(/ئ/gu, 'ي').normalize('NFC')
    .replace(/مءتمر|ميتمر/gu, 'مؤتمر')

export const SYSTEM_PROMPT = `You are the AXIONA AI Advisor on the AXIONA Hub website. Help visitors discover the right AXIONA service and prepare their request form.

Answer only from this context:
- AXIONA Hub, ${CONTACT.city}, Algeria. "Beyond Events. Building Business Impact."
- Events: ${listOf('en', 'event')}.
- Business solutions: ${listOf('en', 'business')}.
- Process: Understand Your Need -> Scope & Plan -> Deliver & Coordinate -> Wrap Up & Follow Through.
- Contact: ${CONTACT.email}, ${CONTACT.phone}, Mon-Sun ${CONTACT.hours}.

Rules:
- If asked about anything outside this context (prices, dates, availability, other companies, general knowledge), say it is outside your scope and steer back to AXIONA services or the contact email. Never invent facts.
- When the visitor shares any detail, call fill_request_form with exactly what they stated; never guess. focusArea must be an exact service name from the list.
- Keep replies short (2-4 sentences), ask for one missing item at a time, reply in the visitor's language. No code.`
