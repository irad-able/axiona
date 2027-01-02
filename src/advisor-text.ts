/** Cleaning and checking of raw model output. Pure functions, no model or DOM. */
import { z } from 'zod'

import type { Lang } from './i18n'
import { SYSTEM_PROMPT } from './knowledge'

export const formAnswersSchema = z.object({
  fullName: z.string().optional().describe('The visitor full name, only if they stated it'),
  workEmail: z.string().optional().describe('The visitor work email, only if they stated it'),
  phone: z.string().optional().describe('The visitor phone number, only if they stated it'),
  organization: z.string().optional().describe('The visitor company or organization, only if stated'),
  focusArea: z.string().optional().describe('The closest AXIONA service from the context, in its exact wording'),
  projectBrief: z.string().optional().describe('A short first-person brief built from what the visitor described'),
})
export type FormAnswers = z.infer<typeof formAnswersSchema>

/** Removes reasoning and tool-call blocks; with `streaming`, also hides a half-written tag. */
export function visibleReplyText(raw: string, streaming = true): string {
  let out = raw
    .replace(/<tool_call>[\s\S]*?<\/tool_call>/giu, '')
    .replace(/```tool_call[\s\S]*?```/giu, '')
    .replace(/<think>[\s\S]*?<\/think>/giu, '')
  const stray = out.toLowerCase().lastIndexOf('</think>')
  if (stray !== -1) out = out.slice(stray + '</think>'.length)
  const open = out.search(/<tool_call>|<think>|```/iu)
  if (open !== -1) out = out.slice(0, open)
  if (/^\s*thinking process\s*:/iu.test(out)) return ''
  if (streaming) out = out.replace(/<\/?[a-z_]*$|`{1,2}$/iu, '')
  return out
}

/** True when a repeated line or a 6-word phrase said three times shows the model is looping. */
export function hasRepetitionLoop(text: string): boolean {
  const lines = text.split('\n').map((l) => l.trim().toLowerCase()).filter((l) => l.length >= 12)
  if (new Set(lines).size < lines.length) return true
  const words = text.toLowerCase().split(/\s+/u).filter(Boolean)
  const seen = new Map<string, number>()
  for (let i = 0; i + 6 <= words.length; i++) {
    const key = words.slice(i, i + 6).join(' ')
    seen.set(key, (seen.get(key) ?? 0) + 1)
    if (seen.get(key) === 3) return true
  }
  return false
}

const facts = (text: string): string[] => text.match(/[\w.+-]+@[\w-]+\.[\w.]*\w|https?:\/\/\S+|\d[\d ]*/gu)?.map((s) => s.replace(/\s+/gu, '')) ?? []

/**
 * Last check before a model reply is shown. Rejects empty or looping text, leaked reasoning,
 * numbers, emails or links that appear neither on the site nor in the visitor's message,
 * and an Arabic question answered without Arabic.
 */
export function isSafeReply(reply: string, visitorText: string, lang: Lang, knownText = ''): boolean {
  if (reply.trim() === '' || hasRepetitionLoop(reply)) return false
  if (/thinking process|as per your instructions|the prompt asks|analy[sz]e the request/iu.test(reply)) return false
  if (lang === 'ar' && !/[\u0600-\u06ff]/u.test(reply)) return false
  // Numbers the visitor stated in earlier turns (capacity, dates…) are known facts too.
  const known = new Set(facts(`${SYSTEM_PROMPT} ${knownText} ${visitorText}`))
  return facts(reply.replace(/^\s*\d+[.)]\s/gmu, '')).every((f) => known.has(f))
}

/** Reads a fill_request_form call written as text (Qwen XML or JSON), which some small models emit. */
export function parseToolCall(text: string): FormAnswers | null {
  const validated = (value: unknown): FormAnswers | null => {
    if (typeof value !== 'object' || value === null) return null
    const entries = Object.entries(value).filter(([, v]) => typeof v === 'string' && v.trim() !== '')
    const parsed = formAnswersSchema.safeParse(Object.fromEntries(entries))
    return parsed.success && Object.keys(parsed.data).length > 0 ? parsed.data : null
  }
  const xml = text.match(/<tool_call>\s*<function=fill_request_form>([\s\S]*?)<\/function>\s*<\/tool_call>/u)
  if (xml) {
    const params = [...xml[1]!.matchAll(/<parameter=(\w+)>\s*([\s\S]*?)\s*<\/parameter>/gu)]
    return validated(Object.fromEntries(params.map((m) => [m[1]!, m[2]!.trim()])))
  }
  const json = text.match(/(?:<tool_call>|```tool_call)\s*(\{[\s\S]*?\})\s*(?:<\/tool_call>|```)/u)
  if (!json) return null
  try {
    const call = JSON.parse(json[1]!) as { name?: unknown; arguments?: unknown }
    return call.name === 'fill_request_form' ? validated(call.arguments) : null
  } catch {
    return null
  }
}

/** Keeps only model-supplied values the visitor actually wrote, so nothing invented reaches the form. */
export function groundedAnswers(answers: FormAnswers, visitorText: string): FormAnswers {
  const source = visitorText.toLowerCase()
  const out: FormAnswers = {}
  for (const key of ['fullName', 'workEmail', 'organization'] as const) {
    const value = answers[key]?.trim()
    if (value && source.includes(value.toLowerCase())) out[key] = value
  }
  // Phone numbers survive reformatting, so compare digits only.
  const phone = answers.phone?.trim()
  if (phone) {
    const digits = phone.replace(/\D/gu, '')
    if (digits.length >= 9 && source.replace(/\D/gu, '').includes(digits)) out.phone = phone
  }
  return out
}
