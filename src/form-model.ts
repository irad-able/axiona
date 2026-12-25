/** Pure form rules, kept apart from the page so they can be tested. */
export interface FormOption { id: string; label: string | null; position: number; value: string }
export interface FormField {
  dataType: string
  id: string
  isMultiple: boolean
  isRequired: boolean
  label: string | null
  name: string
  options: FormOption[]
  /** Hint text for the control. Only the built-in fallback form sets this; server fields never carry it. */
  placeholder?: string
  position: number
}
export interface SiteForm { fields: FormField[]; id: string; isOpen: boolean; name: string | null }
export type Kind = 'checkbox' | 'date' | 'email' | 'number' | 'select' | 'tel' | 'text' | 'textarea'
export interface Cell { fieldId: string; value: string }

/** What Iradable expects for a choice. If a test submission is refused, switch this to 'value'. */
export const CHOICE_SENDS: 'id' | 'value' = 'id'

export const labelOf = (field: FormField): string => field.label?.trim() || field.name

export function kindOf(field: FormField): Kind | null {
  const type = field.dataType.toLowerCase()
  const label = labelOf(field).toLowerCase()
  if (type === 'enum' || type === 'option') return 'select'
  if (type === 'boolean') return 'checkbox'
  if (type === 'date') return 'date'
  if (type === 'int' || type === 'float' || type === 'decimal') return 'number'
  if (type !== 'string' && type !== 'text') return null
  if (/e-?mail/u.test(label)) return 'email'
  if (/phone|mobile|\btel\b/u.test(label)) return 'tel'
  return /details|message|description|comment|brief/u.test(label) ? 'textarea' : 'text'
}

const RANK: Record<Kind, number> = { text: 0, email: 1, tel: 2, number: 3, date: 3, select: 4, textarea: 5, checkbox: 6 }
/** Contact details first, then the request, then consent. Names go before companies. */
export function sortFields(fields: readonly FormField[]): FormField[] {
  const rank = (f: FormField): number => {
    const kind = kindOf(f)
    if (kind === null) return 9
    if (kind === 'text' && !/name/iu.test(labelOf(f))) return 2.5
    return RANK[kind]
  }
  return [...fields].sort((a, b) => rank(a) - rank(b) || a.position - b.position)
}

/**
 * A mailto: link (https://developer.mozilla.org/en-US/docs/Learn_web_development/Core/Structuring_content/Creating_links#email_links)
 * prefilled with the typed answers, for when the backend does not respond. The browser opens the
 * visitor's own mail client with subject and body already filled in; nothing is sent by the site.
 * Empty answers are left out.
 */
export function mailtoHref(email: string, entries: ReadonlyArray<readonly [label: string, value: string]>): string {
  const subject = 'AXIONA project request'
  const body = entries.filter(([, value]) => value.trim() !== '').map(([label, value]) => `${label}: ${value}`).join('\n')
  return `mailto:${email}?subject=${encodeURIComponent(subject)}${body === '' ? '' : `&body=${encodeURIComponent(body)}`}`
}

/** Builds the answers. Empty optional answers are left out. */
export function toCells(fields: readonly FormField[], answers: ReadonlyMap<string, string | boolean>): Cell[] {
  return fields.flatMap((field): Cell[] => {
    const answer = answers.get(field.id)
    if (typeof answer === 'boolean') return [{ fieldId: field.id, value: String(answer) }]
    const value = answer?.trim() ?? ''
    return value === '' ? [] : [{ fieldId: field.id, value }]
  })
}

export function problemWith(field: FormField, answer: string | boolean | undefined): string | null {
  if (field.isRequired && (answer === undefined || answer === false || (typeof answer === 'string' && answer.trim() === ''))) {
    if (kindOf(field) === 'checkbox') return 'Please tick this box to continue.'
    return kindOf(field) === 'select' ? 'Please choose an option.' : `Please enter your ${labelOf(field).toLowerCase()}.`
  }
  if (kindOf(field) === 'email' && typeof answer === 'string' && answer.trim() !== '' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(answer.trim())) {
    return 'Please enter a valid email address.'
  }
  return null
}

/** Lowercase words of 4+ letters, lightly stemmed so "conference" matches "Conferences". */
const words = (text: string): Set<string> => new Set((text.toLowerCase().match(/[a-z]{4,}/gu) ?? []).map((w) => (w.length > 4 && w.endsWith('s') ? w.slice(0, -1) : w)))
/** Finds the choice that best matches a service title, or null when nothing clearly does. */
export function matchOption(topic: string, options: readonly FormOption[]): FormOption | null {
  const wanted = words(topic)
  const scored = options.map((option) => ({ option, score: [...words(option.label ?? option.value)].filter((w) => wanted.has(w)).length }))
  const best = Math.max(0, ...scored.map((s) => s.score))
  const winners = scored.filter((s) => s.score === best)
  return best > 0 && winners.length === 1 ? winners[0]!.option : null
}
