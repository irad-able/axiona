import { extractReasoningMiddleware, isStepCount, streamText, tool, wrapLanguageModel, type ModelMessage } from 'ai'
import { doesBrowserSupportTransformersJS, transformersJS } from '@browser-ai/transformers-js'

import { formAnswersSchema, groundedAnswers, isSafeReply, parseToolCall, visibleReplyText, type FormAnswers } from './advisor-text'
import { answerFromSite, detectLang, extractDetails, isSmallTalk, type Required } from './intents'
import type { Lang } from './i18n'
import { SYSTEM_PROMPT } from './knowledge'

export { SYSTEM_PROMPT }
export * from './advisor-text'

export interface AdvisorHooks {
  /** Applies answers to the page form. Returns the labels that were filled. */
  fill: (answers: FormAnswers) => string[]
  /** Fired once all required items are known, so the page can scroll to the form. */
  onFormComplete?: () => void
  onMainModelReady?: () => void
  /** The page language, used when a message is too short to tell. */
  lang?: () => Lang
}

export interface AdvisorSession {
  /** Loads a language model for open-ended messages. The advisor already answers without it. */
  loadModel: (onStatus: (message: string) => void) => Promise<void>
  send: (text: string, onDelta: (delta: string) => void, signal?: AbortSignal) => Promise<string>
}

interface Loaded { model: any; worker?: Worker }

const REQUIRED: Required[] = ['fullName', 'workEmail', 'projectBrief']
const ASK: Record<Required, Record<Lang, string>> = {
  fullName: { en: 'What is your full name?', fr: 'Quel est votre nom complet ?', ar: 'ما اسمكم الكامل؟' },
  workEmail: { en: 'What is your work email?', fr: 'Quel est votre e-mail professionnel ?', ar: 'ما هو بريدكم المهني؟' },
  projectBrief: { en: 'Can you describe your project in a few words?', fr: 'Pouvez-vous décrire votre projet en quelques mots ?', ar: 'هل يمكنكم وصف مشروعكم في بضع كلمات؟' },
}
const FILLED: Record<Lang, string> = { en: 'I added that to the request form.', fr: "Je l'ai ajouté au formulaire de demande.", ar: 'أضفت ذلك إلى نموذج الطلب.' }
const COMPLETE: Record<Lang, string> = { en: 'Everything required is filled in. Please review the form and send it.', fr: 'Tous les champs requis sont remplis. Vérifiez le formulaire puis envoyez-le.', ar: 'اكتملت الحقول المطلوبة. يرجى مراجعة النموذج وإرساله.' }
const UNKNOWN: Record<Lang, string> = {
  en: 'I can help with AXIONA services and your request form. For anything else, write to contact@axiona-hub.com.',
  fr: 'Je peux vous aider sur les services AXIONA et votre formulaire de demande. Pour le reste, écrivez à contact@axiona-hub.com.',
  ar: 'يمكنني المساعدة في خدمات AXIONA ونموذج الطلب. لغير ذلك، راسلونا على contact@axiona-hub.com.',
}

/** True when the weights are already in the Transformers.js browser cache. */
export async function isModelCached(modelId: string, dtype: string): Promise<boolean> {
  try {
    const cache = await caches.open('transformers-cache')
    for (const file of [`model_${dtype}.onnx_data`, `model_${dtype}.onnx`]) {
      if (await cache.match(`https://huggingface.co/${modelId}/resolve/main/onnx/${file}`)) return true
    }
  } catch { /* no Cache API */ }
  return false
}

/** Chrome's built-in model. Its documented languages do not include Arabic. */
async function loadBrowserModel(onStatus: (message: string) => void): Promise<Loaded | null> {
  try {
    const { browserAI, doesBrowserSupportBrowserAI } = await import('@browser-ai/core')
    if (!doesBrowserSupportBrowserAI()) return null
    const languages = [{ type: 'text' as const, languages: ['en', 'fr'] }]
    const model = browserAI('text', { expectedInputs: languages, expectedOutputs: languages })
    const availability = await model.availability()
    if (availability === 'unavailable') return null
    if (availability !== 'available') {
      await model.createSessionWithProgress((p) => onStatus(`Downloading the browser AI model… ${Math.round(p * 100)}%`))
    }
    return { model }
  } catch (error) {
    console.error('Browser AI model unavailable', error)
    return null
  }
}

/** A downloadable model, always in a worker so the page never freezes. */
async function loadLocalModel(modelId: string, dtype: string, onStatus: (message: string) => void): Promise<Loaded | null> {
  if (!doesBrowserSupportTransformersJS()) return null
  const forceCpu = new URLSearchParams(globalThis.location?.search ?? '').get('ai') === 'cpu'
  for (const device of forceCpu ? ['cpu' as const] : [undefined, 'cpu' as const]) {
    const worker = new Worker(new URL('./ai-worker.ts', import.meta.url), { type: 'module' })
    try {
      const model = transformersJS(modelId, { dtype: dtype as 'q2f16', worker, ...(device && { device }) })
      if ((await model.availability()) === 'unavailable') throw new Error('unavailable')
      onStatus('Downloading the AI advisor…')
      await navigator.storage?.persist().catch(() => false)
      await model.createSessionWithProgress()
      return { model, worker }
    } catch (error) {
      worker.terminate()
      console.error(`AI model failed to load (${device ?? 'auto'})`, error)
    }
  }
  return null
}

export function createAdvisorSession(hooks: AdvisorHooks): AdvisorSession {
  const history: ModelMessage[] = []
  const known: FormAnswers = {}
  let browser: Loaded | null = null
  let quick: Loaded | null = null
  let main: Loaded | null = null
  let loading: Promise<void> | null = null
  let asked: Required | null = null
  let lang: Lang | null = null
  let completed = false

  const missing = (): Required | undefined => REQUIRED.find((key) => !known[key])

  const apply = (answers: FormAnswers): boolean => {
    const entries = Object.entries(answers).filter(([, v]) => v?.trim())
    if (entries.length === 0) return false
    Object.assign(known, Object.fromEntries(entries))
    return hooks.fill(Object.fromEntries(entries)).length > 0
  }

  const dropQuick = (): void => {
    quick?.worker?.terminate()
    quick = null
  }

  /** The small model opens the conversation; the large one downloads behind it and takes over. */
  const loadLocal = async (onStatus: (message: string) => void): Promise<void> => {
    // config reads Vite's import.meta.env, which plain Node tests do not provide.
    const { AI_MODEL_DTYPE, AI_MODEL_ID, FAST_MODEL_DTYPE, FAST_MODEL_ID } = await import('./config.ts')
    // A large model cached from an earlier visit loads directly, with no need for the small one.
    if (!(await isModelCached(AI_MODEL_ID, AI_MODEL_DTYPE))) {
      quick = await loadLocalModel(FAST_MODEL_ID, FAST_MODEL_DTYPE, onStatus)
    }
    main = await loadLocalModel(AI_MODEL_ID, AI_MODEL_DTYPE, onStatus)
  }

  const loadModel = (onStatus: (message: string) => void): Promise<void> => {
    loading ??= (async () => {
      browser = await loadBrowserModel(onStatus)
      if (!browser) await loadLocal(onStatus)
      if (browser || main) hooks.onMainModelReady?.()
      else if (!quick) loading = null
    })()
    return loading
  }

  /** Asks the loaded model; returns '' when there is none, it fails, or its reply does not pass the checks. */
  const askModel = async (text: string, replyLang: Lang, signal?: AbortSignal): Promise<string> => {
    // The small model is English-first, so it only ever answers English messages.
    const active = (replyLang === 'ar' ? null : browser) ?? main ?? (replyLang === 'en' ? quick : null)
    if (!active) return ''
    const small = active === quick
    try {
      const result = streamText({
        model: wrapLanguageModel({ model: active.model, middleware: extractReasoningMiddleware({ tagName: 'think' }) }),
        instructions: SYSTEM_PROMPT,
        messages: [...history.slice(-6), { role: 'user', content: text }],
        temperature: 0.3,
        topP: 0.8,
        topK: 20,
        maxOutputTokens: small ? 120 : 400,
        abortSignal: signal,
        ...(active !== browser && { providerOptions: { 'transformers-js': { enableThinking: false } } }),
        stopWhen: isStepCount(2),
        // The small model cannot call tools reliably; the form is filled from the visitor's words anyway.
        tools: small ? {} : {
          fill_request_form: tool({
            description: 'Fill the request form with details the visitor stated.',
            inputSchema: formAnswersSchema,
            execute: async (answers: FormAnswers) => {
              apply(groundedAnswers(answers, text))
              return { done: true }
            },
          }),
        },
      })
      // Buffered on purpose: a reply is only shown after it has been checked as a whole.
      let raw = ''
      for await (const part of result.textStream) raw += part
      signal?.throwIfAborted()
      // The large model has proven it works, so the small one can be released.
      if (active === main) dropQuick()
      const parsed = parseToolCall(raw)
      if (parsed) apply(groundedAnswers(parsed, text))
      const reply = visibleReplyText(raw, false).trim()
      return isSafeReply(reply, text, replyLang) ? reply : ''
    } catch (error) {
      if (signal?.aborted) throw error
      console.error('AI model failed during generation', error)
      if (active === browser) {
        browser = null
        loading = loadLocal(() => undefined)
      } else if (active === main) {
        main?.worker?.terminate()
        main = null
      } else {
        dropQuick()
      }
      return ''
    }
  }

  const send = async (text: string, onDelta: (delta: string) => void, signal?: AbortSignal): Promise<string> => {
    lang = detectLang(text, lang ?? hooks.lang?.() ?? 'en')
    const details = extractDetails(text, asked)
    // A later, shorter remark must not replace a fuller project description.
    if (known.projectBrief && asked !== 'projectBrief' && (details.projectBrief?.length ?? 0) <= known.projectBrief.length) delete details.projectBrief
    const filled = apply(details)
    const fact = answerFromSite(text, lang)
    const parts: string[] = []
    if (filled) parts.push(FILLED[lang])
    if (fact) parts.push((!filled && isSmallTalk(text) && (await askModel(text, lang, signal))) || fact)
    else if (!filled) parts.push((await askModel(text, lang, signal)) || UNKNOWN[lang])
    signal?.throwIfAborted()

    const next = missing()
    if (filled) {
      asked = next ?? null
      parts.push(next ? ASK[next][lang] : COMPLETE[lang])
      if (!next && !completed) {
        completed = true
        hooks.onFormComplete?.()
      }
    } else if (asked !== 'fullName') {
      asked = null
    }
    const reply = parts.join('\n\n')
    history.push({ role: 'user', content: text }, { role: 'assistant', content: reply })
    onDelta(reply)
    return reply
  }

  return { loadModel, send }
}
