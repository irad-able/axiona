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
 * The in-browser advisor model, as a browser-ai/wllama id (`hf:<repo>/<file>.gguf`).
 * Default is the provider docs' Qwen3-0.6B example: @browser-ai/wllama pins
 * @wllama/wllama@3.6.1, whose llama.cpp predates the Hadamard runtime (upstream
 * b11556+) that Ternary-Bonsai's ternary Q2_0 weights require - verified live on
 * 2026-12-24 (loads, but generates incoherent output, on GPU and CPU alike), and
 * the newer 4.1.0 WASM is ABI-incompatible with the provider's bundled glue.
 * Set VITE_AI_MODEL_ID=hf:prism-ml/Ternary-Bonsai-2-2B-gguf/Ternary-Bonsai-2-2B-Q2_0.gguf
 * to try Bonsai again once the provider moves past wllama 3.6.1.
 */
export const AI_MODEL_ID: string = import.meta.env.VITE_AI_MODEL_ID || 'hf:ggml-org/Qwen3-0.6B-GGUF/Qwen3-0.6B-Q8_0.gguf'
/** Optional wllama WASM binary URL. Unset uses the provider default (jsDelivr, @wllama/wllama@3.6.1 pinned by @browser-ai/wllama). */
export const WLLAMA_WASM_URL: string = import.meta.env.VITE_WLLAMA_WASM_URL || ''

/** Fill these in to turn the footer items into links. Empty items are shown without a link. */
export const LINKS: Record<string, string> = {
  instagram: '',
  linkedin: '',
  privacy: '',
  terms: '',
  x: '',
  youtube: '',
}
