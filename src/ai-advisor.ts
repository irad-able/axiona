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
  /** Loads the model when needed (WebGPU in a worker, with CPU and main-thread fallbacks). Returns the execution mode. */
  ready: (onStatus: (message: string) => void) => Promise<string>
  /** Sends one visitor message, streaming the reply through onDelta. Resolves with the full reply text. */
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
 * Bonsai's chat template makes it emit tool calls as Qwen XML
 * (<tool_call><function=name><parameter=k>value</parameter></function></tool_call>),
 * but @browser-ai/transformers-js only parses JSON inside the fence. Parse the
 * XML form here so the form still gets filled; returns null when there is none.
 */
export function parseXmlToolCall(text: string): FormAnswers | null {
  const block = text.match(/<tool_call>\s*<function=([\w-]+)>([\s\S]*?)<\/function>\s*<\/tool_call>/u)
  if (!block || block[1] !== 'fill_request_form') return null
  const raw: Record<string, string> = {}
  for (const match of block[2]!.matchAll(/<parameter=(\w+)>\s*([\s\S]*?)\s*<\/parameter>/gu)) {
    raw[match[1]!] = match[2]!.trim()
  }
  const parsed = formAnswersSchema.safeParse(Object.fromEntries(Object.entries(raw).filter(([, v]) => v !== '')))
  return parsed.success ? parsed.data : null
}

type TransformersModule = typeof import('@browser-ai/transformers-js')
type TransformersModel = ReturnType<TransformersModule['transformersJS']>

const REQUIRED_ASK: Array<[keyof FormAnswers, string]> = [
  ['fullName', 'your full name'],
  ['workEmail', 'your work email'],
  ['projectBrief', 'a few words about your project'],
]

/**
 * The in-browser advisor: Ternary-Bonsai-2-2B via @browser-ai/transformers-js
 * (Vercel AI SDK v7) - see config.ts for why the model id is an ONNX conversion
 * of prism-ml's GGUF weights rather than the GGUF repo itself.
 * The AI SDK / provider packages are imported lazily, only when the visitor
 * opens the advisor, so the plain page never pays for them.
 *
 * Execution ladder: WebGPU in a Web Worker first (the documented setup, and
 * the 2-bit MatMulNBits ops this model needs are WebGPU ops), then WASM CPU
 * in the worker, then WASM CPU on the main thread. `?ai=cpu` forces CPU.
 * Every failed attempt terminates its worker before the next one starts.
 */
export function createAdvisorSession(hooks: AdvisorHooks): AdvisorSession {
  // No system message in history: AI SDK v7 takes the system prompt via `instructions` (below).
  const history: ModelMessage[] = []
  const known: FormAnswers = {}
  let model: TransformersModel | null = null
  let mode = ''

  const load = async (tj: TransformersModule, device: 'webgpu' | 'cpu', useWorker: boolean, onStatus: (message: string) => void): Promise<TransformersModel> => {
    const { AI_MODEL_DTYPE, AI_MODEL_ID } = await import('./config.ts')
    const worker = useWorker ? new Worker(new URL('./ai-worker.ts', import.meta.url), { type: 'module' }) : undefined
    try {
      const candidate = tj.transformersJS(AI_MODEL_ID, {
        device,
        // Free-form env override; the cast only narrows it for the compiler.
        dtype: AI_MODEL_DTYPE as 'q2f16',
        ...(worker ? { worker } : {}),
      })
      onStatus('Downloading the AI model (about 810 MB, first time only)…')
      await candidate.createSessionWithProgress((progress) => {
        onStatus(progress >= 1 ? 'Loading the AI model…' : `Downloading the AI model… ${Math.round(progress * 100)}%`)
      })
      mode = device === 'webgpu' ? 'WebGPU' : 'WASM CPU'
      return candidate
    } catch (error) {
      worker?.terminate()
      throw error
    }
  }

  const ready = async (onStatus: (message: string) => void): Promise<string> => {
    if (model) return mode
    const tj = await import('@browser-ai/transformers-js')
    if (!tj.doesBrowserSupportTransformersJS()) throw new Error('This browser cannot run the AI model (no WebGPU or WebAssembly).')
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
        model = await load(tj, attempt.device, attempt.worker, onStatus)
        return mode
      } catch (error) {
        lastError = error
      }
    }
    throw lastError instanceof Error ? lastError : new Error('The AI model could not start in this browser.')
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
    if (!model) await ready(() => undefined)
    const { extractReasoningMiddleware, isStepCount, streamText, tool, wrapLanguageModel } = await import('ai')
    history.push({ role: 'user', content: text })
    let filledViaTool = false
    let appliedLabels: string[] = []
    // Keep <think> blocks out of the visible reply text.
    const wrapped = wrapLanguageModel({ model: model!, middleware: extractReasoningMiddleware({ tagName: 'think' }) })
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
    // hands back as plain text. Fill from that when the tool never ran.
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
  }

  return { ready, send }
}
