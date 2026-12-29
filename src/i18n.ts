export type Lang = 'en' | 'fr' | 'ar'

export const LANGS: { code: Lang; label: string; dir: 'ltr' | 'rtl' }[] = [
  { code: 'en', label: 'English', dir: 'ltr' },
  { code: 'fr', label: 'Français', dir: 'ltr' },
  { code: 'ar', label: 'العربية', dir: 'rtl' },
]

const DICT: Record<Lang, Record<string, string>> = {
  en: {
    'logo.tagline': 'Corporate Events & Business Solutions',
    'nav.home': 'Home',
    'nav.expertise': 'Core Expertise',
    'nav.solutions': 'Business Solutions',
    'nav.process': 'Our Process',
    'nav.about': 'About Us',
    'nav.contact': 'Contact',
    'cta.discuss': 'Discuss Your Project<span aria-hidden="true"> →</span>',
    'hero.pill': 'Corporate Events & Business Solutions',
    'hero.title': 'Beyond Events. <span>Building Business Impact.</span>',
    'hero.lead': 'From corporate events and exhibitions to business research, training, branding, and digital solutions.',
    'hero.explore': 'Explore Our Services<span aria-hidden="true"> →</span>',
    'hero.talk': 'Talk to AXIONA AI<span aria-hidden="true"> →</span>',
    'footer.quicklinks': 'Quick Links',
    'footer.contactus': 'Contact Us',
    'footer.follow': 'Follow Us',
    'footer.motto': 'Think. Plan. Grow.',
  },
  fr: {
    'logo.tagline': 'Événements d\'entreprise & solutions business',
    'nav.home': 'Accueil',
    'nav.expertise': 'Expertise clé',
    'nav.solutions': 'Solutions business',
    'nav.process': 'Notre processus',
    'nav.about': 'À propos',
    'nav.contact': 'Contact',
    'cta.discuss': 'Discuter de votre projet<span aria-hidden="true"> →</span>',
    'hero.pill': 'Événements d\'entreprise & solutions business',
    'hero.title': 'Au-delà des événements. <span>Créer l\'impact business.</span>',
    'hero.lead': 'Des événements et salons d\'entreprise à la recherche business, la formation, le branding et les solutions digitales.',
    'hero.explore': 'Découvrir nos services<span aria-hidden="true"> →</span>',
    'hero.talk': 'Parler à l\'IA AXIONA<span aria-hidden="true"> →</span>',
    'footer.quicklinks': 'Liens rapides',
    'footer.contactus': 'Nous contacter',
    'footer.follow': 'Suivez-nous',
    'footer.motto': 'Penser. Planifier. Grandir.',
  },
  ar: {
    'logo.tagline': 'فعاليات الشركات وحلول الأعمال',
    'nav.home': 'الرئيسية',
    'nav.expertise': 'مجالات الخبرة',
    'nav.solutions': 'حلول الأعمال',
    'nav.process': 'منهجية عملنا',
    'nav.about': 'من نحن',
    'nav.contact': 'اتصل بنا',
    'cta.discuss': 'ناقش مشروعك<span aria-hidden="true"> ←</span>',
    'hero.pill': 'فعاليات الشركات وحلول الأعمال',
    'hero.title': 'أبعد من الفعاليات. <span>نصنع أثراً لأعمالكم.</span>',
    'hero.lead': 'من فعاليات الشركات والمعارض إلى أبحاث الأعمال والتدريب والهوية التجارية والحلول الرقمية.',
    'hero.explore': 'استكشف خدماتنا<span aria-hidden="true"> ←</span>',
    'hero.talk': 'تحدث إلى مستشار AXIONA الذكي<span aria-hidden="true"> ←</span>',
    'footer.quicklinks': 'روابط سريعة',
    'footer.contactus': 'تواصل معنا',
    'footer.follow': 'تابعنا',
    'footer.motto': 'فكّر. خطّط. انمُ.',
  },
}

const STORAGE_KEY = 'axiona.lang'

export function getStoredLang(): Lang {
  try {
    const v = localStorage.getItem(STORAGE_KEY)
    if (v === 'en' || v === 'fr' || v === 'ar') return v
  } catch { /* ignore */ }
  return 'en'
}

export function applyLang(lang: Lang): void {
  const meta = LANGS.find((l) => l.code === lang)!
  document.documentElement.lang = lang
  document.documentElement.dir = meta.dir
  const dict = DICT[lang]
  document.querySelectorAll<HTMLElement>('[data-i18n]').forEach((node) => {
    const key = node.getAttribute('data-i18n')!
    if (dict[key] !== undefined) node.innerHTML = dict[key]
  })
  // handle placeholders
  document.querySelectorAll<HTMLElement>('[data-i18n-placeholder]').forEach((node) => {
    const key = node.getAttribute('data-i18n-placeholder')!
    if (dict[key] !== undefined && (node instanceof HTMLInputElement || node instanceof HTMLTextAreaElement)) node.placeholder = dict[key]
  })
  try { localStorage.setItem(STORAGE_KEY, lang) } catch { /* ignore */ }
  const current = document.querySelector<HTMLElement>('.lang-current')
  if (current) current.textContent = lang.toUpperCase()
}

export function initLang(): void {
  applyLang(getStoredLang())
}
