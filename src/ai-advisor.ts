import { extractReasoningMiddleware, isStepCount, streamText, tool, wrapLanguageModel, type ModelMessage } from 'ai'
import { doesBrowserSupportTransformersJS, transformersJS } from '@browser-ai/transformers-js'
import { z } from 'zod'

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
- Common questions, answered from the context above: "What services does AXIONA offer?" -> name the events and business solutions above. "I need help planning a corporate event." (or any project) -> ask for their name, work email, and a few project details, then fill the form. "How does AXIONA work with clients?" -> Understand Your Need, Scope & Plan, Deliver & Coordinate, Wrap Up & Follow Through. "How can I contact AXIONA?" -> give the email, phone, and hours above.

Rules:
- If the visitor asks about anything outside this context (general knowledge, other companies, news, prices, discounts, availability, guarantees), politely say that is outside what you can help with, and steer back to AXIONA services or the contact email above. Never invent prices, dates, availability, or facts that are not in this context.
- When the visitor shares any detail (name, email, organization, the service they want, or their project), call fill_request_form with exactly the details they stated. Never guess or invent a name, email, or any other detail they did not say.
- For focusArea, copy the service name exactly from the context list above (for example "Conferences & Forums" or "Project & Data Research"). Never invent, translate, or reword a service name.
- For projectBrief, write a short first-person brief from what the visitor said, including stated dates, audience size, place, or goals.
- After filling the form, confirm in one short sentence what you filled in, and ask for the next missing required item. The required items are: full name, work email, project brief.
- Keep replies short (two to four sentences), ask for one missing item at a time, and reply in the visitor's language. Never write code or code blocks.`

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
  /** Fired after a turn that filled at least one form field, so the page can scroll to the form. */
  onFormFilled?: () => void
  /** Fired once the main (Bonsai) model has taken over from the quick model. */
  onMainModelReady?: () => void
}

export interface AdvisorSession {
  /** Loads the quick model, then keeps downloading the main model in the background. */
  ready: (onStatus: (message: string) => void) => Promise<void>
  /** Sends one visitor message (quick model until the main model is ready), streaming the reply through onDelta. Resolves with the full reply text. */
  send: (text: string, onDelta: (delta: string) => void, signal?: AbortSignal) => Promise<string>
}

/**
 * The reply as the visitor should see it: tool-call fences and ALL model
 * reasoning removed - only the final response text remains. Reasoning hides
 * in three shapes, all stripped here:
 * - a closed <think>...</think> block,
 * - prompt-primed reasoning with no opening tag, ending at the first stray
 *   </think> (everything through it is dropped; verified live with Bonsai),
 * - a plain-text "Thinking Process:" preamble, kept hidden until a
 *   final-answer marker appears, then only that segment is shown.
 * An unclosed <think> cuts the text there; with `holdPartial` (streaming) a
 * trailing partial tag prefix ("<tool_c", "<thi", ...) is also held back, so
 * nothing half-open ever flashes on screen.
 */
/**
 * Loop guard for degenerate small-model output: this advisor never legitimately
 * emits code, so a code fence ends the reply; and a repeated substantive line
 * ends it before the repeat (the classic small-model repetition loop, which
 * otherwise runs to max tokens and poisons the conversation history).
 */
function sanitizeLoop(value: string): string {
  const fence = value.indexOf('```')
  const lines = (fence === -1 ? value : value.slice(0, fence)).split('\n')
  const seen = new Set<string>()
  let end = lines.length
  lines.forEach((line, i) => {
    const key = line.trim().toLowerCase()
    if (key.length < 12) return
    if (seen.has(key) && end === lines.length) end = i
    seen.add(key)
  })
  const cutText = lines.slice(0, end).join('\n')
  const repeatAt = repetitionCut(cutText)
  return repeatAt === -1 ? cutText : cutText.slice(0, repeatAt)
}

/**
 * Char index where a 6-word phrase occurs for the third time, or -1. Catches
 * intra-line phrase loops ("What is the answer to the question: ..." repeated
 * mid-sentence) that whole-line checks miss.
 */
function repetitionCut(value: string): number {
  const words = [...value.matchAll(/\S+/gu)]
    .map((m) => ({ word: m[0].toLowerCase().replace(/^[^a-z0-9]+|[^a-z0-9]+$/gu, ''), index: m.index }))
    .filter((w) => w.word !== '')
  const seen = new Map<string, number>()
  for (let i = 0; i + 6 <= words.length; i++) {
    const key = words.slice(i, i + 6).map((w) => w.word).join(' ')
    const count = (seen.get(key) ?? 0) + 1
    seen.set(key, count)
    if (count === 3) return words[i]!.index
  }
  return -1
}

function stripReasoningAndFences(text: string): string {
  let out = text
    .replace(/<tool_call>[\s\S]*?<\/tool_call>/giu, '')
    .replace(/<think>[\s\S]*?<\/think>/giu, '')
  const strayClose = out.toLowerCase().indexOf('</think>')
  if (strayClose !== -1) out = out.slice(strayClose + '</think>'.length)
  return out
}

const REASONING_CUES = [
  /thinking process\s*:/iu,
  /let's (?:think|refine|analyze|analyse|calculate|draft)\b/iu,
  /as per your instructions/iu,
  /final check/iu,
  /the prompt asks/iu,
  /refining for flow/iu,
  /analyze the request/iu,
  /step \d+\s*:/iu,
]

/**
 * True when the (fence/reasoning-stripped) text reads like the model's
 * internal monologue rather than a reply to the visitor - e.g. prompt-primed
 * reasoning that ran out of tokens before its closing tag, leaving a tail
 * fragment like "…as per your instructions. Let's refine the solution…".
 * Two or more distinct cues are required, so a normal answer that happens
 * to say "let's plan" once is unaffected.
 */
export function looksLikeReasoning(text: string): boolean {
  const stripped = stripReasoningAndFences(text)
  return REASONING_CUES.filter((cue) => cue.test(stripped)).length >= 2
}

/** True when the raw reply degenerates into repetition (repeated substantive line, or a 6-word phrase three times). */
export function hasRepetitionLoop(text: string): boolean {
  const stripped = stripReasoningAndFences(text)
  if (repetitionCut(stripped) !== -1) return true
  const seen = new Set<string>()
  for (const line of stripped.split('\n')) {
    const key = line.trim().toLowerCase()
    if (key.length < 12) continue
    if (seen.has(key)) return true
    seen.add(key)
  }
  return false
}

export function visibleReplyText(text: string, holdPartial = true): string {
  let out = stripReasoningAndFences(text)
  const lower = out.toLowerCase()
  const cuts = [lower.indexOf('<tool_call>'), lower.indexOf('<think>')].filter((i) => i !== -1)
  if (cuts.length > 0) out = out.slice(0, Math.min(...cuts))
  if (/^\s*thinking process\s*:/iu.test(out)) {
    const markers = [...out.matchAll(/(?:^|\n)[ \t]*\*{0,2}(?:final answer|final number|answer|result)\*{0,2}\s*:/giu)]
    const last = markers.at(-1)
    return last ? sanitizeLoop(out.slice(last.index).trimStart()) : ''
  }
  // Primed reasoning with no closing tag yet (or never): hide it while it reads
  // like internal monologue; a real final answer after </think> is unaffected.
  if (looksLikeReasoning(out)) return ''
  out = sanitizeLoop(out)
  if (holdPartial) {
    const finalLower = out.toLowerCase()
    let hold = 0
    for (const tag of ['<tool_call>', '<think>', '</think>']) {
      for (let n = Math.min(tag.length - 1, out.length); n > 0; n--) {
        if (finalLower.endsWith(tag.slice(0, n)) && n > hold) hold = n
      }
    }
    if (hold > 0) out = out.slice(0, -hold)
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
export function parseToolCall(text: string): FormAnswers | null {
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
  // Browser-AI provider emits tool calls as a ```tool_call fenced JSON block.
  const fence = text.match(/```tool_call\s*(\{[\s\S]*?\})\s*```/u)
  if (fence) {
    try {
      const call = JSON.parse(fence[1]!) as { name?: unknown; arguments?: unknown }
      if (call.name === 'fill_request_form') return validated(call.arguments)
    } catch {
      return null
    }
  }
  return null
}

type PreparedModel = ReturnType<typeof transformersJS>
interface LoadedModel {
  model: any
  worker?: Worker
  /** True when this loaded model is the browser's built-in AI (Chrome Prompt API). */
  isBrowser?: boolean
}

const REQUIRED_ASK: Array<[keyof FormAnswers, string]> = [
  ['fullName', 'your full name'],
  ['workEmail', 'your work email'],
  ['projectBrief', 'a few words about your project'],
]

/**
 * Whether a model's ONNX weights are already in the browser Cache API
 * (`transformers-cache`, where Transformers.js stores them keyed by the
 * request URL for the default `main` revision) - i.e. downloaded on a
 * previous visit. Checks the external-data file, falling back to the
 * single-file variant.
 */
export async function isModelCached(modelId: string, dtype: string): Promise<boolean> {
  try {
    if (typeof caches === 'undefined') return false
    const cache = await caches.open('transformers-cache')
    for (const file of [`model_${dtype}.onnx_data`, `model_${dtype}.onnx`]) {
      if (await cache.match(`https://huggingface.co/${modelId}/resolve/main/onnx/${file}`)) return true
    }
    return false
  } catch {
    return false
  }
}

const cpuRequested = (): boolean => new URLSearchParams(globalThis.location?.search ?? '').get('ai') === 'cpu'
const makeWorker = (): Worker => new Worker(new URL('./ai-worker.ts', import.meta.url), { type: 'module' })

/**
 * Loads one model the documented way (browser-ai transformers-js usage):
 * `transformersJS(id, { dtype, worker })`, then `availability()` and
 * `createSessionWithProgress()` for the download. The provider picks WebGPU
 * when the browser has it (`device: "auto"` default) and caches the model
 * files in the Cache API. If the worker path fails, retries once on the CPU
 * main thread.
 */
async function loadModel(
  modelId: string,
  dtype: string,
  downloadingText: string,
  onStatus: (message: string) => void,
): Promise<LoadedModel> {
  const prepare = async (model: PreparedModel): Promise<void> => {
    if ((await model.availability()) === 'unavailable') throw new Error('This browser cannot run the AI model.')
    onStatus(downloadingText)
    await model.createSessionWithProgress()
  }
  const worker = makeWorker()
  try {
    const model = transformersJS(modelId, {
      dtype: dtype as 'q2f16',
      worker,
      ...(cpuRequested() ? { device: 'cpu' as const } : {}),
    })
    await prepare(model)
    return { model, worker }
  } catch (error) {
    worker.terminate()
    console.error('AI model failed in worker, retrying on CPU main thread', error)
    const model = transformersJS(modelId, { dtype: dtype as 'q2f16', device: 'cpu' })
    await prepare(model)
    return { model }
  }
}

/**
 * The in-browser advisor, with two models (see config.ts):
 * - a quick model (SmolLM2-135M, ~120 MB) that downloads and loads first, so
 *   the visitor can chat almost immediately, and
 * - the main model (Ternary-Bonsai-2-2B, ~810 MB) that keeps downloading in
 *   the background and takes over as soon as it is ready: from then on every
 *   reply is generated by Bonsai. The quick worker stays alive until Bonsai
 *   has answered successfully once, then it is terminated; if Bonsai
 *   generation fails, the quick model takes over again for good.
 * Both run through @browser-ai/transformers-js + Vercel AI SDK v7 - this file
 * only calls the documented `transformersJS(...)` / `streamText(...)` surface
 * (the provider encapsulates Transformers.js; nothing here imports it
 * directly). Model files are cached by the provider in the browser Cache API
 * (`transformers-cache`), so later visits skip the download; ready() also
 * asks for persistent storage so the cache is not evicted under quota pressure.
 * This module is imported lazily by main.ts, so the plain page never pays for it.
 */
export function createAdvisorSession(hooks: AdvisorHooks): AdvisorSession {
  // No system message in history: AI SDK v7 takes the system prompt via `instructions` (below).
  const history: ModelMessage[] = []
  const known: FormAnswers = {}
  let browser: LoadedModel | null = null
  let browserPromise: Promise<LoadedModel> | null = null
  let browserFailed = false
  let quick: LoadedModel | null = null
  let main: LoadedModel | null = null
  let quickPromise: Promise<LoadedModel> | null = null
  let mainPromise: Promise<void> | null = null
  let statusListener: ((message: string) => void) | null = null
  let inFlight = 0
  let retireQuick = false
  /** Set once Bonsai has produced a successful reply; only then is the quick worker terminated. */
  let mainProven = false
  /** Set when Bonsai generation fails (not on user abort): the quick model serves all later turns. */
  let mainFailed = false

  /** Ask the browser to keep origin storage (the model cache) across eviction pressure. Best effort. */
  const requestPersistence = async (): Promise<void> => {
    try {
      await navigator.storage?.persist()
    } catch {
      // Persistent storage is best-effort only.
    }
  }

  const terminateQuick = (): void => {
    quick?.worker?.terminate()
    quick = null
    retireQuick = false
  }

  /** Downloads/loads the main model in the background; on success it takes over from the quick model. Never rejects. */
  const loadMainInBackground = (): Promise<void> => {
    mainPromise ??= (async () => {
      try {
        // config is dynamic-imported: it reads Vite's import.meta.env, which Node tests do not provide.
        const { AI_MODEL_DTYPE, AI_MODEL_ID } = await import('./config.ts')
        main = await loadModel(AI_MODEL_ID, AI_MODEL_DTYPE, 'Downloading the AI advisor…', (message) =>
          statusListener?.(message),
        )
        retireQuick = true
        hooks.onMainModelReady?.()
        statusListener?.('AI advisor ready.')
      } catch (error) {
        console.error('Main AI model unavailable, keeping the quick model', error)
      }
    })()
    return mainPromise
  }

  /** Load the browser's built-in AI model (Chrome Prompt API) if available. Returns null if unavailable/failed. */
  const tryBrowserModel = async (onStatus: (message: string) => void): Promise<LoadedModel | null> => {
    try {
      const { browserAI, doesBrowserSupportBrowserAI } = await import('@browser-ai/core')
      if (!doesBrowserSupportBrowserAI()) return null
      const model = browserAI()
      const availability = await model.availability()
      if (availability === 'unavailable') return null
      if (availability !== 'available') {
        onStatus('Downloading the browser AI model…')
        await model.createSessionWithProgress((progress) => {
          onStatus(`Downloading the browser AI model… ${Math.round(progress * 100)}%`)
        })
      }
      return { model, isBrowser: true }
    } catch (error) {
      console.error('Browser AI model unavailable, falling back to HuggingFace', error)
      return null
    }
  }

  const loadTransformers = async (onStatus: (message: string) => void): Promise<void> => {
    if (!doesBrowserSupportTransformersJS()) throw new Error('This browser cannot run the AI model (no WebGPU or WebAssembly).')
    await requestPersistence()
    const { AI_MODEL_DTYPE, AI_MODEL_ID, FAST_MODEL_DTYPE, FAST_MODEL_ID } = await import('./config.ts')
    // First start: if the main model is already cached from a previous visit, use it
    // directly and skip the quick model entirely.
    if (await isModelCached(AI_MODEL_ID, AI_MODEL_DTYPE)) {
      try {
        main = await loadModel(AI_MODEL_ID, AI_MODEL_DTYPE, 'Loading the AI advisor…', onStatus)
        hooks.onMainModelReady?.()
        return
      } catch (error) {
        console.error('Cached main model failed to load, falling back to the quick model', error)
        main = null
      }
    }
    if (!quickPromise) {
      quickPromise = loadModel(FAST_MODEL_ID, FAST_MODEL_DTYPE, 'Downloading the AI advisor…', onStatus).catch((error) => {
        quickPromise = null
        throw error
      })
    }
    quick = await quickPromise
    void loadMainInBackground()
  }

  const ready = async (onStatus: (message: string) => void): Promise<void> => {
    statusListener ??= onStatus
    // First try: the browser's built-in AI model (no download of HF weights).
    if (!browserFailed) {
      const loaded = await tryBrowserModel(onStatus)
      if (loaded) {
        browser = loaded
        hooks.onMainModelReady?.()
        statusListener?.('AI advisor ready.')
        return
      }
      browserFailed = true
    }
    // Fallback: HuggingFace via transformers.js.
    await loadTransformers(onStatus)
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
    // Browser model (tier 0) wins, then Bonsai (main), then the quick model.
    let active = browserFailed ? (mainFailed ? quick : (main ?? quick)) : (browser ?? (mainFailed ? quick : (main ?? quick)))
    if (!active) {
      await ready(() => undefined)
      active = browserFailed ? (mainFailed ? quick : (main ?? quick)) : (browser ?? (mainFailed ? quick : (main ?? quick)))
    }
    if (!active) throw new Error('The AI model could not start in this browser.')
    const usingBrowser = active?.isBrowser === true
    const usingMain = !usingBrowser && active === main && !mainFailed
    history.push({ role: 'user', content: text })
    inFlight++
    try {
      let filledViaTool = false
      let appliedLabels: string[] = []
      // Keep <think> blocks out of the visible reply text.
      const model = wrapLanguageModel({ model: active.model, middleware: extractReasoningMiddleware({ tagName: 'think' }) })
      // System prompt via `instructions`: the AI SDK injects it as a system message
      // into the provider prompt (convertToLanguageModelPrompt prepends it), so the
      // chat template renders it for both transformers-js and browser-ai providers.
      const result = streamText({
        model,
        instructions: SYSTEM_PROMPT,
        messages: history,
        // PrismML's non-thinking sampling for Bonsai 2 (thinking is off below);
        // its presence penalty is not supported by this provider, so it is omitted.
        // The quick 135M model gets tamer sampling and a shorter cap: at Bonsai's
        // settings it hallucinates and can loop repetitively to max tokens.
        temperature: usingBrowser ? 0.7 : (usingMain ? 0.7 : 0.5),
        topP: usingBrowser ? 0.9 : (usingMain ? 0.8 : 0.9),
        topK: 20,
        // Main/browser cap is roomy so any primed reasoning can finish (and be stripped)
        // instead of truncating mid-thought into a leaked fragment.
        maxOutputTokens: usingBrowser ? 512 : (usingMain ? 768 : 160),
        abortSignal: signal,
        ...(usingBrowser ? {} : { providerOptions: { 'transformers-js': { enableThinking: false } } }),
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
      for await (const textPart of result.textStream) {
        rawText += textPart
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
        const parsed = parseToolCall(rawText)
        if (parsed && Object.keys(parsed).length > 0) {
          hooks.onToolCall?.()
          appliedLabels = hooks.fill(parsed)
          remember(parsed)
        }
      }
      let reply = cleaned
      // The quick model sometimes degenerates into a repetition loop: replace it with a clean
      // generic reply (or the deterministic confirmation) so neither the visitor nor the
      // conversation history ever sees the loop.
      if (!usingMain && hasRepetitionLoop(rawText)) {
        reply = appliedLabels.length > 0
          ? confirmation(appliedLabels)
          : 'Hello! How can I help you with an AXIONA service today? Tell me about your event or project.'
      }
      // Nothing final survived stripping (e.g. reasoning ate the whole budget): generic reply.
      if (reply === '' && appliedLabels.length === 0) {
        reply = 'Hello! How can I help you with an AXIONA service today? Tell me about your event or project.'
      }
      if (appliedLabels.length > 0) hooks.onFormFilled?.()
      if (reply === '' && appliedLabels.length > 0) {
        reply = confirmation(appliedLabels)
        onDelta(reply)
      }
      history.push({ role: 'assistant', content: reply })
      if (usingMain) mainProven = true
      return reply
    } catch (error) {
      if (signal?.aborted) throw error
      if (usingBrowser) {
        console.error('Browser AI model failed during generation, falling back to HuggingFace', error)
        browserFailed = true
        browser = null
        // Lazily bring up the transformers flow and retry once.
        try {
          await loadTransformers(statusListener ?? (() => undefined))
        } catch (e) {
          console.error('Transformers fallback failed', e)
          throw error
        }
        history.pop()
        return send(text, onDelta, signal)
      }
      if (usingMain) {
        console.error('Main AI model failed during generation, falling back to the quick model', error)
        mainFailed = true
        main?.worker?.terminate()
        main = null
      }
      throw error
    } finally {
      inFlight--
      if (retireQuick && mainProven && inFlight === 0) terminateQuick()
    }
  }

  return { ready, send }
}
