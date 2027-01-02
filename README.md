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

Clicking the sparkle icon (or "Talk to AXIONA AI") opens a chat that runs in the visitor's browser. It follows the six-step diagnostic flow from the AXIONA advisor specification, as a deterministic state machine in `src/workflow.ts` — the model never drives the steps, so the whole flow works in English, French and Arabic with no download at all:

1. Identify the service (the site's 12 services are mapped under the 5 specification categories in `src/knowledge.ts`, each with its checklist of documents) and the basics: concept, field, wilaya/location, capacity, approximate date.
2. Present only that category's checklist; the visitor answers by number ("prepared: 1, 3"), "all/none", or by naming items.
3. Recommend only the AXIONA services matching the missing items; the visitor agrees, corrects an item, or adds a requirement.
4. Collect full name, email and optional phone (skipped when already given).
5. Present the Brief Snapshot and ask for confirmation.
6. Only on explicit confirmation ("yes", "موافق", "أرسل"…), open the visitor's mail app with the confirmed snapshot addressed to `contact@axiona-hub.com`. The site sends no mail itself; replacing the `dispatch` hook in `src/main.ts` with the Iradable form submission makes step 6 fully automatic once the production API is public.

Questions about services, contact, hours, location, process, prices and dates are answered from `src/knowledge.ts` and `src/intents.ts` at any step without advancing it, and a question about a checklist item is answered with that item's simplified description. Name, email, phone, organization and project details are read from the visitor's own words and written into the form, without replacing what they typed.

Open-ended messages outside the flow go to a model. Chrome's built-in AI is used when available (not for Arabic). Otherwise SmolLM2-135M opens the conversation (English only) and Bonsai takes over once downloaded. A cached Bonsai loads directly. Models download when the chat is first opened, and not at all when the browser asks to save data. A model reply is discarded if it contains a number, email or link that is neither on the site nor stated by the visitor.

Model ids can be changed with `VITE_AI_MODEL_ID`, `VITE_AI_MODEL_DTYPE`, `VITE_FAST_MODEL_ID` and `VITE_FAST_MODEL_DTYPE`.

## Translations

Page text lives in `src/i18n.ts` and is applied to elements marked `data-i18n`. Labels of the server form are shown as the server sends them.
