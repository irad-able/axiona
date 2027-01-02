import { extractReasoningMiddleware, isStepCount, streamText, tool, wrapLanguageModel, type ModelMessage } from 'ai'
import { doesBrowserSupportTransformersJS, transformersJS } from '@browser-ai/transformers-js'

import { formAnswersSchema, groundedAnswers, isSafeReply, parseToolCall, visibleReplyText, type FormAnswers } from './advisor-text'
import { answerFromSite, detectLang, extractDetails, isSmallTalk, type Required } from './intents'
import type { Lang } from './i18n'
import { SYSTEM_PROMPT, categoryOfService } from './knowledge'
import {
  alreadySentText, applyAnswersToIntake, buildSnapshot, categoryOf, changeAskText, checklistText, confirmRepeatText,
  confirmText, contactText, createIntake, correctionKind, doneText, explainItem, findCategory, isAddRequest, isSkip,
  knownFacts, missingContactField, parseChecklist, parseDecision, recommendText, stepPrompt, type IntakeState,
} from './workflow'

export { SYSTEM_PROMPT }
export * from './advisor-text'

export interface AdvisorHooks {
  /** Applies answers to the page form. Returns the labels that were filled. */
  fill: (answers: FormAnswers) => string[]
  /** Fired once the Brief Snapshot is ready, so the page can mirror it into the form. */
  onFormComplete?: () => void
  /** Sends the confirmed summary. The chat only calls this after explicit confirmation. */
  dispatch?: (snapshot: string, state: Readonly<IntakeState>) => void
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

const REASK_CHECKLIST: Record<Lang, string> = {
  en: 'I could not tell which items are prepared from that. Please reply with the item numbers, for example "prepared: 1, 3", or name the items.',
  fr: 'Je n’ai pas pu déterminer quels éléments sont préparés. Veuillez répondre avec les numéros, par exemple « préparés : 1, 3 », ou nommez les éléments.',
  ar: 'لم أستطع تحديد أي الملفات جاهزة من ذلك. يرجى الرد بأرقام الملفات، مثلًا «جاهز: 1، 3»، أو اذكروا أسماء الملفات.',
}
const AGREE_REASK: Record<Lang, string> = {
  en: 'Please reply "yes" if you agree with this list, or tell me what to change or add.',
  fr: 'Veuillez répondre « oui » si vous êtes d’accord avec cette liste, ou dites-moi quoi changer ou ajouter.',
  ar: 'يرجى الرد بـ«نعم» إن وافقتم على هذه القائمة، أو أخبروني بما تريدون تغييره أو إضافته.',
}
const INVALID_EMAIL: Record<Lang, string> = {
  en: 'That does not look like a valid email address.',
  fr: 'Cela ne ressemble pas à une adresse e-mail valide.',
  ar: 'يبدو أن ذلك ليس بريدًا إلكترونيًا صالحًا.',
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
  const intake = createIntake()
  let browser: Loaded | null = null
  let quick: Loaded | null = null
  let main: Loaded | null = null
  let loading: Promise<void> | null = null
  let lang: Lang | null = null
  let completed = false

  const apply = (answers: FormAnswers): boolean => {
    const entries = Object.entries(answers).filter(([, v]) => v?.trim())
    if (entries.length === 0) return false
    Object.assign(known, Object.fromEntries(entries))
    applyAnswersToIntake(intake, Object.fromEntries(entries))
    return hooks.fill(Object.fromEntries(entries)).length > 0
  }

  /** The item the advisor is currently waiting for, for extraction from bare replies. */
  const expecting = (): Required | null => {
    if (intake.step === 'contact') return missingContactField(intake) ?? null
    if (intake.step === 'identify' && !intake.overview) return 'projectBrief'
    return null
  }

  /** Enters the confirmation step and mirrors the snapshot into the page form. */
  const enterConfirm = (replyLang: Lang): string => {
    intake.step = 'confirm'
    const snapshot = buildSnapshot(intake, replyLang)
    const answers: FormAnswers = { projectBrief: snapshot, focusArea: intake.focusArea ?? categoryOf(intake)?.name.en }
    Object.assign(known, answers)
    hooks.fill(answers)
    if (!completed) {
      completed = true
      hooks.onFormComplete?.()
    }
    return confirmText(intake, replyLang)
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

  /** Base prompt plus the current step, category checklist and stated facts — sized for small models. */
  const instructions = (replyLang: Lang): string => {
    const category = categoryOf(intake)
    const lines = [SYSTEM_PROMPT, `Current intake step: ${intake.step}. Reply language: ${replyLang}.`]
    if (category) {
      lines.push(`Chosen category: ${category.name.en}. Its checklist items: ${category.items.map((i) => i.name.en).join('; ')}. Prepared: ${intake.prepared.length}. Missing: ${intake.missing.length}.`)
    }
    const facts = knownFacts(intake)
    if (facts) lines.push(`Facts the visitor stated (reuse exactly, invent nothing): ${facts}`)
    return lines.join('\n')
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
        instructions: instructions(replyLang),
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
      return isSafeReply(reply, text, replyLang, knownFacts(intake)) ? reply : ''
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
    const replyLang = lang
    const details = extractDetails(text, expecting())
    // A later, shorter remark must not replace a fuller project description.
    if (intake.overview && expecting() !== 'projectBrief' && (details.projectBrief?.length ?? 0) <= intake.overview.length) delete details.projectBrief
    apply(details)

    if (!intake.categoryId) {
      const category = findCategory(text) ?? (details.focusArea ? categoryOfService(details.focusArea) : undefined)
      if (category) {
        intake.categoryId = category.id
        if (!intake.focusArea) {
          intake.focusArea = details.focusArea ?? category.name.en
          apply({ focusArea: intake.focusArea })
        }
      }
    }

    const finish = (reply: string): string => {
      signal?.throwIfAborted()
      history.push({ role: 'user', content: text }, { role: 'assistant', content: reply })
      onDelta(reply)
      return reply
    }

    if (intake.sent) {
      const fact = answerFromSite(text, replyLang)
      if (fact) return finish(`${fact}\n\n${alreadySentText(replyLang)}`)
      const open = /[?؟]/u.test(text) || isSmallTalk(text) ? await askModel(text, replyLang, signal) : ''
      return finish(open || alreadySentText(replyLang))
    }

    // Questions about a checklist item are answered from the knowledge base, without advancing.
    if (/[?؟]/u.test(text)) {
      const item = explainItem(text)
      if (item) return finish(`${item.name[replyLang]} — ${item.desc[replyLang]}\n\n${stepPrompt(intake, replyLang)}`)
    }

    // Site questions are answered on the spot and the current step resumes afterwards.
    const fact = answerFromSite(text, replyLang)
    if (fact) return finish(`${fact}\n\n${stepPrompt(intake, replyLang)}`)

    const category = categoryOf(intake)
    switch (intake.step) {
      case 'identify': {
        if (category && (intake.overview || isSkip(text))) {
          intake.step = 'checklist'
          return finish(checklistText(intake, replyLang))
        }
        if (category) return finish(stepPrompt(intake, replyLang))
        const open = /[?؟]/u.test(text) || isSmallTalk(text) ? await askModel(text, replyLang, signal) : ''
        return finish(open ? `${open}\n\n${stepPrompt(intake, replyLang)}` : stepPrompt(intake, replyLang))
      }
      case 'checklist': {
        const parsed = category ? parseChecklist(text, category) : null
        if (!parsed) return finish(`${REASK_CHECKLIST[replyLang]}\n\n${checklistText(intake, replyLang)}`)
        intake.prepared = parsed.prepared
        intake.missing = parsed.missing
        intake.step = 'recommend'
        return finish(recommendText(intake, replyLang))
      }
      case 'recommend': {
        const decision = parseDecision(text)
        if (decision === 'yes') {
          intake.step = 'contact'
          const field = missingContactField(intake)
          return finish(field ? contactText(field, replyLang) : enterConfirm(replyLang))
        }
        const kind = correctionKind(text)
        if (kind && category) {
          const parsed = parseChecklist(text, category)
          if (parsed) {
            if (kind === 'prepared') {
              intake.prepared = [...new Set([...intake.prepared, ...parsed.prepared])]
              intake.missing = intake.missing.filter((id) => !parsed.prepared.includes(id))
            } else {
              intake.missing = [...new Set([...intake.missing, ...parsed.missing])]
              intake.prepared = intake.prepared.filter((id) => !parsed.missing.includes(id))
            }
            return finish(recommendText(intake, replyLang))
          }
        }
        if (decision === 'no' || isAddRequest(text) || text.trim().split(/\s+/u).length >= 4) {
          if (decision !== 'no' && text.trim()) intake.extra = intake.extra ? `${intake.extra}; ${text.trim()}` : text.trim()
          return finish(decision === 'no' ? `${changeAskText(replyLang)}\n\n${recommendText(intake, replyLang)}` : recommendText(intake, replyLang))
        }
        return finish(`${AGREE_REASK[replyLang]}\n\n${recommendText(intake, replyLang)}`)
      }
      case 'contact': {
        const field = missingContactField(intake)
        if (!field) return finish(enterConfirm(replyLang))
        if (field === 'phone' && isSkip(text) && !intake.phone) intake.phoneSkipped = true
        const next = missingContactField(intake)
        if (!next) return finish(enterConfirm(replyLang))
        const invalidEmail = field === 'workEmail' && /@/u.test(text) && !intake.workEmail
        return finish(invalidEmail ? `${INVALID_EMAIL[replyLang]}\n\n${contactText(next, replyLang)}` : contactText(next, replyLang))
      }
      case 'confirm': {
        const decision = parseDecision(text)
        if (decision === 'yes') {
          intake.sent = true
          try { hooks.dispatch?.(buildSnapshot(intake, replyLang), intake) } catch (error) { console.error('Dispatch failed', error) }
          return finish(doneText(replyLang))
        }
        if (decision === 'no') {
          intake.step = 'recommend'
          return finish(`${changeAskText(replyLang)}\n\n${recommendText(intake, replyLang)}`)
        }
        return finish(confirmRepeatText(replyLang))
      }
      case 'done': {
        const open = await askModel(text, replyLang, signal)
        return finish(open || doneText(replyLang))
      }
    }
  }

  return { loadModel, send }
}
