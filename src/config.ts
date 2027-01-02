/** Public settings of the site. */
export const FORM_ID: string = import.meta.env.VITE_FORM_ID || '01a2a455-3998-765c-b096-ed4656a044bd'
/** Iradable public API, for example https://www.iradable.com/graphql */
export const API_URL: string = import.meta.env.VITE_API_URL || '/graphql'
/** Publishable key (irapk_...). It is public and only works on the websites listed for it. */
export const API_KEY: string = import.meta.env.VITE_IRADABLE_KEY || ''
export const CAP_ENDPOINT: string = import.meta.env.VITE_CAP_ENDPOINT || ''
/** Where the mailto: fallback sends the request when the backend does not respond. */
export const CONTACT_EMAIL: string = import.meta.env.VITE_CONTACT_EMAIL || 'contact@axiona-hub.com'
/**
 * The in-browser advisor model: Ternary-Bonsai-2-2B, run through
 * @browser-ai/transformers-js (Transformers.js loads ONNX models only).
 * prism-ml/Ternary-Bonsai-2-2B-gguf ships GGUF files, which that provider
 * cannot load, so the default is the ONNX conversion of the same ternary
 * weights (Mike0021/Ternary-Bonsai-2-2B-text-ONNX, converted from prism-ml's
 * MLX pack and validated against PrismML's llama.cpp fork; Apache-2.0).
 * Set VITE_AI_MODEL_ID to any other Transformers.js ONNX repo to swap models.
 * The six-step diagnostic flow itself is deterministic code (src/workflow.ts)
 * and needs no model; these models only answer open questions outside it.
 */
export const AI_MODEL_ID: string = import.meta.env.VITE_AI_MODEL_ID || 'Mike0021/Ternary-Bonsai-2-2B-text-ONNX'
/** ONNX weight dtype to load for AI_MODEL_ID. Bonsai's conversion is stored as `q2f16` (2-bit codes with fp16 scales). */
export const AI_MODEL_DTYPE: string = import.meta.env.VITE_AI_MODEL_DTYPE || 'q2f16'
/**
 * The quick model that loads first, so the advisor is usable while the main
 * (Bonsai) model is still downloading: SmolLM2-135M-Instruct at `q4f16`
 * (~118 MB of weights, ~121 MB with tokenizer files - the smallest instruct
 * ONNX export available; nothing official ships at or under 100 MB).
 * It handles chat immediately; reliable tool-calling is a 135M stretch goal,
 * so form filling mainly relies on Bonsai once it takes over (plus the
 * email safety net in main.ts). Point VITE_FAST_MODEL_ID at any other
 * Transformers.js ONNX instruct repo to swap it.
 */
export const FAST_MODEL_ID: string = import.meta.env.VITE_FAST_MODEL_ID || 'HuggingFaceTB/SmolLM2-135M-Instruct'
/** ONNX weight dtype to load for FAST_MODEL_ID. */
export const FAST_MODEL_DTYPE: string = import.meta.env.VITE_FAST_MODEL_DTYPE || 'q4f16'

/** Fill these in to turn the footer items into links. Empty items are shown without a link. */
export const LINKS: Record<string, string> = {
  instagram: '',
  linkedin: '',
  privacy: '',
  terms: '',
  x: '',
  youtube: '',
}
