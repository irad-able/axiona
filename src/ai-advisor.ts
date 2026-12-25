import { z } from 'zod'

import type { ModelMessage } from 'ai'

/**
 * The advisor may only answer from this context: the facts published on this site.
 * Anything else gets a polite redirect to the services, the form, or our email.
 */
export const SYSTEM_PROMPT = `You are the AXIONA AI Advisor, a guide on the AXIONA Hub website. Your only job is to help a visitor discover the right AXIONA service and prepare their project request form.

Answer ONLY from this context about AXIONA:
- AXIONA Hub, in Tlemcen, Algeria. Slogan: "Beyond Events. Building Business Impact."
- Core expertise (events): Conferences & Forums; Exhibitions & Trade Fairs; Executive Workshops; Executive Networking; Team-Building; Product Launches & Inaugurations.
- Business solutions: Project & Data Research; Training & Capacity Building; Marketing & Brand Identity; Digital & AI Solutions. Also: Business Consulting; Research & Strategy.
- Our process: 1) Understand Your Need, 2) Scope & Plan, 3) Deliver & Coordinate, 4) Wrap Up & Follow Through.
- Contact: email contact@axiona-hub.com, phone +213 555 123 456, open Monday to Sunday, 9:00 AM to 6:00 PM.

Rules:
- If the visitor asks about anything outside this context (general knowledge, other companies, news, prices, discounts, availability, guarantees), politely say that is outside what you can help with, and steer back to AXIONA services or the contact email above. Never invent prices, dates, availability, or facts that are not in this context.
- When the visitor shares any detail (name, email, organization, the service they want, or their project), call fill_request_form with exactly the details they stated. Never guess or invent a name, email, or any other detail they did not say.
- For focusArea, copy the service name exactly from the context list above (for example "Conferences & Forums" or "Project & Data Research"). Never invent, translate, or reword a service name.
- For projectBrief, write a short first-person brief from what the visitor said, including stated dates, audience size, place, or goals.
- After filling the form, confirm in one short sentence what you filled in, and ask for the next missing required item. The required items are: full name, work email, project brief.
- Keep replies short (two to four sentences), ask for one missing item at a time, and reply in the visitor's language.`

/** What the fill_request_form tool can carry. Every field is optional: only what the visitor stated. */
export const formAnswersSchema = z.object({
  fullName: z.string().optional().describe('The visitor full name, only if they stated it'),
  workEmail: z.string().optional().describe('The visitor work email, only if they stated it'),
  organization: z.string().optional().describe('The visitor company or organization, only if stated'),
  focusArea: z.string().optional().describe('The closest AXIONA service from the context, in its exact wording'),
  projectBrief: z.string().optional().describe('A short first-person brief built from what the visitor described'),
})

export type FormAnswers = z.infer<typeof formAnswersSchema>

export interface AdvisorHooks {
  /** Applies extracted answers to the page form. Returns the labels that were filled. */
  fill: (answers: FormAnswers) => string[]
  onToolCall?: () => void
}

export interface AdvisorSession {
  /** Loads the quick model, then keeps downloading the main model in the background. Resolves with the quick model's mode label. */
  ready: (onStatus: (message: string) => void) => Promise<string>
  /** Sends one visitor message (quick model until the main model is ready), streaming the reply through onDelta. Resolves with the full reply text. */
  send: (text: string, onDelta: (delta: string) => void, signal?: AbortSignal) => Promise<string>
}

const FENCE_OPEN = '<tool_call>'

/**
 * The reply as the visitor should see it: tool-call fences removed.
 * A fence that has not closed yet cuts the text there; with `holdPartial`
 * (streaming) a trailing partial "<tool_call" prefix is also held back, so a
 * fence split across chunks never flashes on screen.
 */
export function visibleReplyText(text: string, holdPartial = true): string {
  const withoutBlocks = text.replace(/<tool_call>[\s\S]*?<\/tool_call>/gu, '')
  const open = withoutBlocks.indexOf(FENCE_OPEN)
  let out = open === -1 ? withoutBlocks : withoutBlocks.slice(0, open)
  if (holdPartial) {
    for (let n = Math.min(FENCE_OPEN.length - 1, out.length); n > 0; n--) {
      if (out.endsWith(FENCE_OPEN.slice(0, n))) return out.slice(0, -n)
    }
  }
  return out
}

/**
 * Parses a fill_request_form call out of the raw reply, in either dialect the
 * models emit: Bonsai's Qwen XML (<tool_call><function=name><parameter=k>v
 * </parameter></function></tool_call>) or a JSON fence (<tool_call>{"name":
 * "fill_request_form","arguments":{...}}</tool_call>). The provider itself
 * only handles the JSON form, and unreliably for small models, so the app
 * parses both. Returns null when there is no usable call.
 */
export function parseXmlToolCall(text: string): FormAnswers | null {
  const validated = (value: unknown): FormAnswers | null => {
    if (typeof value !== 'object' || value === null) return null
    const entries = Object.entries(value as Record<string, unknown>).filter(
      ([, v]) => typeof v === 'string' && v.trim() !== '',
    )
    const parsed = formAnswersSchema.safeParse(Object.fromEntries(entries))
    return parsed.success && Object.keys(parsed.data).length > 0 ? parsed.data : null
  }
  const xml = text.match(/<tool_call>\s*<function=([\w-]+)>([\s\S]*?)<\/function>\s*<\/tool_call>/u)
  if (xml && xml[1] === 'fill_request_form') {
    const raw: Record<string, string> = {}
    for (const match of xml[2]!.matchAll(/<parameter=(\w+)>\s*([\s\S]*?)\s*<\/parameter>/gu)) {
      raw[match[1]!] = match[2]!.trim()
    }
    return validated(raw)
  }
  const json = text.match(/<tool_call>\s*(\{[\s\S]*?\})\s*<\/tool_call>/u)
  if (json) {
    try {
      const call = JSON.parse(json[1]!) as { name?: unknown; arguments?: unknown }
      if (call.name === 'fill_request_form') return validated(call.arguments)
    } catch {
      return null
    }
  }
  return null
}

type TransformersModule = typeof import('@browser-ai/transformers-js')
type TransformersModel = ReturnType<TransformersModule['transformersJS']>

interface Slot {
  model: TransformersModel
  worker?: Worker
  /** Short execution label, e.g. "WebGPU". */
  deviceLabel: string
}

const REQUIRED_ASK: Array<[keyof FormAnswers, string]> = [
  ['fullName', 'your full name'],
  ['workEmail', 'your work email'],
  ['projectBrief', 'a few words about your project'],
]

/**
 * The in-browser advisor, with two models (see config.ts):
 * - a quick model (SmolLM2-135M, ~120 MB) that downloads and loads first, so
 *   the visitor can chat almost immediately, and
 * - the main model (Ternary-Bonsai-2-2B, ~810 MB) that keeps downloading in
 *   the background and takes over as soon as it is ready (the quick worker is
 *   then terminated, once no reply is in flight on it).
 * Both run through @browser-ai/transformers-js + Vercel AI SDK v7, in Web
 * Workers. Model files are cached by Transformers.js in the browser Cache API
 * (`transformers-cache`), so later visits skip the download; ready() also
 * asks for persistent storage so the cache is not evicted under quota pressure.
 * The AI SDK / provider packages are imported lazily, only when the visitor
 * opens the advisor, so the plain page never pays for them.
 *
 * Execution ladder per model: WebGPU in a worker (Bonsai's 2-bit MatMulNBits
 * ops are WebGPU ops), then WASM CPU in a worker, then WASM CPU on the main
 * thread. `?ai=cpu` forces CPU. Every failed attempt terminates its worker.
 */
export function createAdvisorSession(hooks: AdvisorHooks): AdvisorSession {
  // No system message in history: AI SDK v7 takes the system prompt via `instructions` (below).
  const history: ModelMessage[] = []
  const known: FormAnswers = {}
  let fastSlot: Slot | null = null
  let mainSlot: Slot | null = null
  let mainPromise: Promise<void> | null = null
  let fastPromise: Promise<Slot> | null = null
  let statusListener: ((message: string) => void) | null = null
  let persisted = false
  let inFlight = 0
  let retireFast = false

  /** Ask the browser to keep origin storage (the model cache) across eviction pressure. Best effort. */
  const requestPersistence = async (): Promise<void> => {
    try {
      persisted = typeof navigator !== 'undefined' && !!navigator.storage?.persist && (await navigator.storage.persist())
    } catch {
      persisted = false
    }
  }

  const loadAttempt = async (
    tj: TransformersModule,
    ids: { modelId: string; dtype: string },
    device: 'webgpu' | 'cpu',
    useWorker: boolean,
    onStatus: (message: string) => void,
    downloadingText: string,
  ): Promise<Slot> => {
    const worker = useWorker ? new Worker(new URL('./ai-worker.ts', import.meta.url), { type: 'module' }) : undefined
    try {
      const candidate = tj.transformersJS(ids.modelId, {
        device,
        // Free-form env override; the cast only narrows it for the compiler.
        dtype: ids.dtype as 'q2f16',
        ...(worker ? { worker } : {}),
      })
      onStatus(downloadingText)
      await candidate.createSessionWithProgress((progress) => {
        onStatus(progress >= 1 ? 'Loading the AI model…' : `Downloading the AI model… ${Math.round(progress * 100)}%`)
      })
      return { model: candidate, worker, deviceLabel: device === 'webgpu' ? 'WebGPU' : 'WASM CPU' }
    } catch (error) {
      worker?.terminate()
      throw error
    }
  }

  const loadWithLadder = async (
    tj: TransformersModule,
    ids: { modelId: string; dtype: string },
    onStatus: (message: string) => void,
    downloadingText: string,
  ): Promise<Slot> => {
    const cpuRequested = new URLSearchParams(globalThis.location?.search ?? '').get('ai') === 'cpu'
    const hasGpu = typeof navigator !== 'undefined' && 'gpu' in navigator
    const attempts: Array<{ device: 'webgpu' | 'cpu'; worker: boolean; note: string }> = []
    if (hasGpu && !cpuRequested) attempts.push({ device: 'webgpu', worker: true, note: 'Loading the AI model on the GPU…' })
    attempts.push({ device: 'cpu', worker: true, note: 'WebGPU unavailable — loading on the CPU (WASM)…' })
    attempts.push({ device: 'cpu', worker: false, note: 'Loading the AI model on the CPU…' })
    let lastError: unknown = null
    for (const attempt of attempts) {
      try {
        onStatus(attempt.note)
        return await loadAttempt(tj, ids, attempt.device, attempt.worker, onStatus, downloadingText)
      } catch (error) {
        lastError = error
      }
    }
    throw lastError instanceof Error ? lastError : new Error('The AI model could not start in this browser.')
  }

  const terminateFast = (): void => {
    fastSlot?.worker?.terminate()
    fastSlot = null
    retireFast = false
  }

  /** Downloads/loads the main model in the background; on success it takes over from the quick model. Never rejects. */
  const loadMainInBackground = (tj: TransformersModule): Promise<void> => {
    mainPromise ??= (async () => {
      try {
        const { AI_MODEL_DTYPE, AI_MODEL_ID } = await import('./config.ts')
        const slot = await loadWithLadder(
          tj,
          { modelId: AI_MODEL_ID, dtype: AI_MODEL_DTYPE },
          (message) => statusListener?.(message),
          'Downloading the main AI model (Ternary-Bonsai-2-2B, about 810 MB, first time only)…',
        )
        mainSlot = slot
        if (inFlight === 0) terminateFast()
        else retireFast = true
        statusListener?.(
          `Main AI model ready · Ternary-Bonsai-2-2B · ${slot.deviceLabel}. ` +
            (persisted ? 'Both models are cached in this browser for your next visit.' : 'Answers now use the full model.'),
        )
      } catch (error) {
        console.error('Main AI model unavailable, keeping the quick model', error)
        statusListener?.('The main AI model could not finish loading — the quick model stays available.')
      }
    })()
    return mainPromise
  }

  const ensureFast = async (tj: TransformersModule, onStatus: (message: string) => void): Promise<Slot> => {
    if (fastSlot) return fastSlot
    fastPromise ??= (async () => {
      const { FAST_MODEL_DTYPE, FAST_MODEL_ID } = await import('./config.ts')
      fastSlot = await loadWithLadder(
        tj,
        { modelId: FAST_MODEL_ID, dtype: FAST_MODEL_DTYPE },
        onStatus,
        'Downloading the quick AI model (about 120 MB, first time only)…',
      )
      return fastSlot
    })().catch((error) => {
      fastPromise = null
      throw error
    })
    return fastPromise
  }

  const ready = async (onStatus: (message: string) => void): Promise<string> => {
    statusListener ??= onStatus
    const tj = await import('@browser-ai/transformers-js')
    if (!tj.doesBrowserSupportTransformersJS()) throw new Error('This browser cannot run the AI model (no WebGPU or WebAssembly).')
    await requestPersistence()
    const slot = await ensureFast(tj, onStatus)
    void loadMainInBackground(tj)
    return `quick model · SmolLM2-135M · ${slot.deviceLabel}`
  }

  const remember = (answers: FormAnswers): void => {
    for (const [key, value] of Object.entries(answers)) {
      if (value) (known as Record<string, string>)[key] = value
    }
  }

  /** Deterministic confirmation for the turn where the model only emitted the tool call and no words. */
  const confirmation = (appliedLabels: string[]): string => {
    const filled = `I've filled in ${appliedLabels.join(', ')} on the request form.`
    const missing = REQUIRED_ASK.find(([key]) => !known[key]?.trim())
    return missing
      ? `${filled} Could you share ${missing[1]}?`
      : `${filled} You can review everything and send the request in the Contact section below.`
  }

  const send = async (text: string, onDelta: (delta: string) => void, signal?: AbortSignal): Promise<string> => {
    const slot = mainSlot ?? fastSlot ?? (await ready(() => undefined), mainSlot ?? fastSlot)
    if (!slot) throw new Error('The AI model could not start in this browser.')
    const { extractReasoningMiddleware, isStepCount, streamText, tool, wrapLanguageModel } = await import('ai')
    history.push({ role: 'user', content: text })
    inFlight++
    try {
      let filledViaTool = false
      let appliedLabels: string[] = []
      // Keep <think> blocks out of the visible reply text.
      const wrapped = wrapLanguageModel({ model: slot.model, middleware: extractReasoningMiddleware({ tagName: 'think' }) })
      const result = streamText({
        model: wrapped,
        instructions: SYSTEM_PROMPT,
        messages: history,
        // PrismML's non-thinking sampling for Bonsai 2 (thinking is off below);
        // its presence penalty is not supported by this provider, so it is omitted.
        temperature: 0.7,
        topP: 0.8,
        topK: 20,
        maxOutputTokens: 384,
        abortSignal: signal,
        providerOptions: { 'transformers-js': { enableThinking: false } },
        stopWhen: isStepCount(2),
        tools: {
          fill_request_form: tool({
            description: 'Fill the AXIONA request form fields with details the visitor stated. Call this whenever the visitor shares any name, email, organization, service interest, or project detail.',
            inputSchema: formAnswersSchema,
            execute: async (answers: FormAnswers) => {
              hooks.onToolCall?.()
              filledViaTool = true
              appliedLabels = hooks.fill(answers)
              remember(answers)
              return {
                appliedFields: appliedLabels,
                instruction:
                  'Confirm those fields in one short sentence. If any required item (full name, work email, project brief) is still missing, ask for exactly that one item next.',
              }
            },
          }),
        },
      })
      // Stream only what the visitor should see; tool fences are parsed below, never shown.
      let rawText = ''
      let sent = 0
      for await (const delta of result.textStream) {
        rawText += delta
        const visible = visibleReplyText(rawText)
        if (visible.length > sent) {
          onDelta(visible.slice(sent))
          sent = visible.length
        }
      }
      const cleaned = visibleReplyText(rawText, false).trim()
      // The provider parses JSON fences only; Bonsai emits Qwen XML, which it
      // hands back as plain text. Fill from either dialect when the tool never ran.
      if (!filledViaTool) {
        const parsed = parseXmlToolCall(rawText)
        if (parsed && Object.keys(parsed).length > 0) {
          hooks.onToolCall?.()
          appliedLabels = hooks.fill(parsed)
          remember(parsed)
        }
      }
      let reply = cleaned
      if (reply === '' && appliedLabels.length > 0) {
        reply = confirmation(appliedLabels)
        onDelta(reply)
      }
      history.push({ role: 'assistant', content: reply })
      return reply
    } finally {
      inFlight--
      if (retireFast && inFlight === 0) terminateFast()
    }
  }

  return { ready, send }
}
