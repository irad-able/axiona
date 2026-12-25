# AXIONA website

A static site for AXIONA Hub. Iradable provides three things: the **form**, the **sheet** that stores each request, and the **notification email**. No key or password is stored in this repository.

## Run it locally

1. Run the Iradable backend (see External websites in its `docs/api.md`).
2. Create a publishable key for `http://localhost:31010` and put it in `.env` as `VITE_IRADABLE_KEY` (copy `.env.example`).
3. Start the site:

       npm install
       npm run dev

4. Open http://localhost:31010. Form requests go to the API on port 31000.

`npm test` checks the form rules. `npm run package` creates `axiona-site.zip`, ready to upload as a static app.

## Set up the email (Gmail)

A Gmail **passkey** only signs a person in; it cannot send mail. Use an **app password**.

1. Turn on 2-Step Verification in the Google account that will send the mail.
2. Create an app password at https://myaccount.google.com/apppasswords
3. Check that OpenBao is running and that the backend has `OPENBAO_ADDR` and `OPENBAO_TOKEN`. Without it, Iradable refuses to save email accounts.
4. In the dashboard, open `/axiona-hub/settings/email` and add an SMTP account. The "from" address is the Gmail address. The secret is one line, with `@` written as `%40` and the app password without spaces:

       smtps://NAME%40gmail.com:APPPASSWORD@smtp.gmail.com:465

5. On the form, turn on submission notifications and set the recipients. With none set, the organization's owners receive them.

Type the password only into the dashboard. Do not put it in this repository, in `.env` or in a chat.

## Test before launch

Send one request, then check that the row is in the sheet with the right **Service interest**, and that the email arrives. If the request is refused because of the service, change `CHOICE_SENDS` in `src/form-model.ts` from `'id'` to `'value'`.

If the backend does not respond, the section never dead-ends and never shows an error. When the form cannot load, a built-in copy of the original "Discuss Your Project" fields (Full Name, Work Email, Organization, Focus Area, Project Brief) is shown cleanly; submitting it opens the visitor's mail client with the answers prefilled to `VITE_CONTACT_EMAIL` (default `contact@axiona-hub.com`). A note at the bottom of the form ("In case of any issues, you can use our email directly: …") links to the same prefilled email - it is also what appears, with the typed answers, when a server-form submission fails. The server form is used whenever it responds.

## Going live on Vercel

The Iradable API must be public on the internet first: Vercel visitors cannot reach `localhost`. Until then the site shows the built-in email form.

1. In production Iradable, create a key for `https://axiona-business.vercel.app`, plus the final domain when there is one.
2. In Vercel, open Project Settings > Environment Variables and set:

   | Name | Value |
   | --- | --- |
   | `VITE_API_URL` | `https://YOUR-IRADABLE-DOMAIN/graphql` |
   | `VITE_IRADABLE_KEY` | the `irapk_` key |
   | `VITE_FORM_ID` | the form's id in the production database |
   | `VITE_CAP_ENDPOINT` | `https://YOUR-IRADABLE-DOMAIN/cap/SITE_KEY/` |

3. Redeploy. Vite reads these values while building, so a change needs a new deployment.

Notes:

- All four are public values. Vercel preview addresses are refused because they are not on the key's list.
- The Cap script also downloads files from cdn.jsdelivr.net.
- SEO metadata (canonical, Open Graph, Twitter card, JSON-LD, web manifest) uses origin-relative URLs (`/`, `/og-image.webp`) so it follows whatever origin hosts the site; if the site is ever served under a subpath, update those URLs in `index.html`. The canonical/hreflang links carry a `vite-ignore` attribute: without it Vite tries to bundle `href="/"` as an asset (and fails the build). The social image is `public/og-image.webp` (a copy of the hero), kept at a stable path instead of a hashed build asset. The JSON-LD `Organization` mirrors the footer (email, Tlemcen address, Mon–Sun 9:00–18:00); the phone number is published in the footer but left out of the structured data until it is confirmed.

## Still needed from AXIONA

- Social media addresses, and Privacy Policy and Terms pages. Add them in `src/config.ts`; until then those footer items are not links.
- Confirmation of the phone number `+213 555 123 456`.
- The tagline: the site uses "Business Solutions" from the approved copy, while the logo file says "Business Scaling".

## The AI Advisor

Clicking the sparkle icon next to "AXIONA AI Advisor" (or "Talk to AXIONA AI") opens a chat that runs a real LLM **locally in the visitor's browser** - no server, no API key - via [@browser-ai/transformers-js](https://www.browser-ai.dev/docs/ai-sdk-v7/transformers-js/usage) with the Vercel AI SDK (`src/ai-advisor.ts`, worker in `src/ai-worker.ts`). The AI packages load lazily, but downloading starts in the background about 1.5 s after the page opens: first the quick model (SmolLM2-135M-Instruct at `q4f16`, ~120 MB), which makes the chat usable within seconds, then the main Bonsai model (~810 MB) in the background; when Bonsai is ready it takes over automatically and the quick worker is terminated. Both models are cached in the browser Cache API (`transformers-cache`) after the first download, and the advisor asks for persistent storage (`navigator.storage.persist()`) so the cache is not evicted under quota pressure; later visits skip the downloads entirely. The first generation on a CPU takes a while.

The model is **Ternary-Bonsai-2-2B** (`prism-ml/Ternary-Bonsai-2-2B-gguf`). That repo ships GGUF files, which Transformers.js cannot load (it runs ONNX), so the default is `Mike0021/Ternary-Bonsai-2-2B-text-ONNX` - a community ONNX conversion of the same ternary weights (from prism-ml's MLX pack, validated against PrismML's llama.cpp fork, Apache-2.0), loaded at dtype `q2f16`. Point `VITE_AI_MODEL_ID` / `VITE_AI_MODEL_DTYPE` (see `.env.example`) at any other Transformers.js ONNX repo to swap models. The quick model is `HuggingFaceTB/SmolLM2-135M-Instruct` at dtype `q4f16` (~121 MB including tokenizer files - the smallest instruct ONNX export available; no official instruct model ships at or under 100 MB), overridable via `VITE_FAST_MODEL_ID` / `VITE_FAST_MODEL_DTYPE`. The earlier wllama/GGUF attempt was dropped: `@browser-ai/wllama` pins `@wllama/wllama@3.6.1`, whose llama.cpp predates the Hadamard runtime (upstream b11556+) the GGUF weights require, and it generated incoherent output.

Execution ladder (shown in the status line): WebGPU in a Web Worker when available (this model's 2-bit `MatMulNBits` ops are WebGPU ops), else WASM CPU in the worker, else WASM CPU on the main thread; each failed attempt terminates its worker before the next. `?ai=cpu` in the page URL forces the CPU path. Thinking is off (`enableThinking: false`) with PrismML's non-thinking sampling (temperature 0.7, top_p 0.8, top_k 20; its presence penalty is not supported by the provider). If neither WebGPU nor WebAssembly works, the advisor reports it and the plain form + direct email remain.

The system prompt (`SYSTEM_PROMPT` in `src/ai-advisor.ts`) grounds every answer in AXIONA-only context: the services, process, contact details, and hours published on this site. Anything outside that gets a polite redirect; the prompt forbids inventing prices, availability, or facts. A single tool, `fill_request_form`, carries whatever the visitor stated (name, work email, organization, closest service, project brief) into the request form - server form or fallback form - and the reply confirms what was filled and asks for the next missing required item. One quirk: the provider only parses JSON tool-call fences, while Bonsai emits Qwen XML `<tool_call><function=…>` calls (verified live: the model fills all fields in XML, the provider tool never fires), so the advisor also parses that XML form itself (`parseToolCall`, which also accepts the JSON fence dialect), hides fences from the streamed reply, and writes a short confirmation when the model sent only the tool call. The advisor uses only the provider's documented surface (`transformersJS(...)` + `availability()`/`createSessionWithProgress()` + AI SDK `streamText(...)`); it never imports `@huggingface/transformers` directly - that package is the provider's peer dependency (auto-installed by npm) and stays internal to it. The quick 135M model rarely emits tool calls at all (verified live: it chats instead, or loops on format hints), so during the brief download window it mainly answers questions under the same system prompt, while reliable form filling starts once Bonsai takes over - the email safety net in `main.ts` fills a stated work email either way. Assistant replies stream into the bubble as they are generated (reasoning and tool fences already stripped by the session) and render as Markdown via TanStack Markdown's streaming HTML renderer (`@tanstack/markdown/html/streaming`, final render with `@tanstack/markdown/html`).

The chips and the one-line advisor input remain as the no-AI path: they carry the chosen service and the visitor's words into the form and scroll to it.
