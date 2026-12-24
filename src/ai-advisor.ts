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
  /** Loads the model when needed (with the GPU -> WASM CPU -> compat fallback ladder). Returns the execution mode. */
  ready: (onStatus: (message: string) => void) => Promise<string>
  /** Sends one visitor message, streaming the reply through onDelta. Resolves with the full reply text. */
  send: (text: string, onDelta: (delta: string) => void, signal?: AbortSignal) => Promise<string>
}

type WllamaModule = typeof import('@browser-ai/wllama')
type WllamaModel = ReturnType<WllamaModule['wllama']>

const MODE_LABEL = (gpu: boolean, jspi: boolean): string =>
  gpu ? 'WebGPU' : jspi ? 'WASM CPU' : 'WASM CPU (compat)'

/**
 * The in-browser advisor: Ternary-Bonsai-2 (GGUF) via browser-ai/wllama + Vercel AI SDK.
 * The AI SDK / provider packages are imported lazily, only when the visitor opens the advisor,
 * so the plain page never pays for them.
 *
 * Execution ladder: WebGPU when the browser has it; otherwise explicit WASM CPU
 * (n_gpu_layers: 0 - the faster JSPI build, or the provider's Asyncify compat build
 * where JSPI is missing, e.g. Safari; Firefox always lands on CPU). If a GPU session
 * fails to start, loading retries once on CPU. If even WASM is unavailable, ready()
 * rejects and the page falls back to the plain form + direct email.
 */
export function createAdvisorSession(hooks: AdvisorHooks): AdvisorSession {
  // No system message in history: AI SDK v7 takes the system prompt via `instructions` (below).
  const history: ModelMessage[] = []
  let model: WllamaModel | null = null
  let mode = ''

  const load = async (bw: WllamaModule, forceCpu: boolean, onStatus: (message: string) => void): Promise<WllamaModel> => {
    const { AI_MODEL_ID, WLLAMA_WASM_URL } = await import('./config.ts')
    // ?ai=cpu forces the WASM CPU path (support/diagnostics; also skips slow software-GPU stacks).
    const cpuRequested = new URLSearchParams(globalThis.location?.search ?? '').get('ai') === 'cpu'
    const gpu = !forceCpu && !cpuRequested && bw.checkWebGPU()
    const candidate = bw.wllama(AI_MODEL_ID, {
      loadParams: gpu ? { n_ctx: 4096 } : { n_ctx: 4096, n_gpu_layers: 0 },
      ...(WLLAMA_WASM_URL ? { wasmPaths: { default: WLLAMA_WASM_URL } } : {}),
    })
    const availability = await candidate.availability()
    if (availability === 'unavailable') throw new Error('This browser cannot run the AI model (no WebAssembly).')
    if (availability === 'downloadable') {
      onStatus('Downloading the AI model (about 550 MB, first time only)…')
      await candidate.createSessionWithProgress((progress) => {
        onStatus(`Downloading the AI model… ${Math.round(progress * 100)}%`)
      })
    }
    mode = MODE_LABEL(gpu, bw.checkJSPI())
    return candidate
  }

  const ready = async (onStatus: (message: string) => void): Promise<string> => {
    if (model) return mode
    const bw = await import('@browser-ai/wllama')
    if (!bw.doesBrowserSupportWllama()) throw new Error('This browser cannot run the AI model (no WebAssembly).')
    onStatus(bw.checkWebGPU() ? 'Loading the AI model on the GPU…' : 'WebGPU unavailable — loading on the CPU (WASM)…')
    try {
      model = await load(bw, false, onStatus)
    } catch (error) {
      if (!bw.checkWebGPU()) throw error
      onStatus('GPU could not start — switching to the WASM CPU fallback…')
      model = await load(bw, true, onStatus)
    }
    return mode
  }

  const send = async (text: string, onDelta: (delta: string) => void, signal?: AbortSignal): Promise<string> => {
    if (!model) await ready(() => undefined)
    const { extractReasoningMiddleware, isStepCount, streamText, tool, wrapLanguageModel } = await import('ai')
    history.push({ role: 'user', content: text })
    // Keep <think> blocks out of the visible reply text.
    const wrapped = wrapLanguageModel({ model: model!, middleware: extractReasoningMiddleware({ tagName: 'think' }) })
    const result = streamText({
      model: wrapped,
      instructions: SYSTEM_PROMPT,
      messages: history,
      // Qwen3 non-thinking sampling (thinking is off below): temp 0.6 / top_p 0.95 / top_k 20.
      temperature: 0.6,
      topP: 0.95,
      topK: 20,
      maxOutputTokens: 320,
      abortSignal: signal,
      providerOptions: { wllama: { enableThinking: false } },
      // A 0.6B model's native tool-choice is unreliable (observed: it sometimes just lists the
      // fields as text), so every turn must go through the tool; the schema is all-optional.
      toolChoice: 'required',
      stopWhen: isStepCount(3),
      tools: {
        fill_request_form: tool({
          description: 'Fill the AXIONA request form fields with details the visitor stated. Call this whenever the visitor shares any name, email, organization, service interest, or project detail.',
          inputSchema: formAnswersSchema,
          execute: async (answers: FormAnswers) => {
            hooks.onToolCall?.()
            const appliedFields = hooks.fill(answers)
            return {
              appliedFields,
              instruction:
                'Confirm those fields in one short sentence. If any required item (full name, work email, project brief) is still missing, ask for exactly that one item next.',
            }
          },
        }),
      },
    })
    for await (const delta of result.textStream) onDelta(delta)
    const reply = await result.text
    history.push({ role: 'assistant', content: reply })
    return reply
  }

  return { ready, send }
}
