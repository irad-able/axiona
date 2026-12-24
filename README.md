# AXIONA website

A static site for AXIONA Hub. Iradable provides three things: the **form**, the **sheet** that stores each request, and the **notification email**. No key or password is stored in this repository.

## Run it locally

1. In the Iradable backend, add the two entries from `iradable/graphql-operations.additions.json` to `graphql-operations.json`, then restart the API. It refuses any operation that is not in that file. Your frontend CI also compares this file with its own queries, so add the same two operations there or allow them in that check.
2. Start the site:

       npm install
       npm run dev

3. Open http://localhost:31010. Form requests go to the API on port 31000.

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

## Going live

- The live site calls `/_iradable/graphql` on its own address. That route comes with Iradable static app hosting (`iradable-static-apps.zip`), which still has to be added to the platform.
- The production API requires its Cap security check. Set `VITE_CAP_ENDPOINT` to the public Cap URL including the site key, and allow the AXIONA domain in Cap. The Cap script also downloads files from cdn.jsdelivr.net.
- SEO metadata (canonical, Open Graph, Twitter card, JSON-LD, web manifest) uses origin-relative URLs (`/`, `/og-image.webp`) so it follows whatever origin hosts the site; if the site is ever served under a subpath, update those URLs in `index.html`. The canonical/hreflang links carry a `vite-ignore` attribute: without it Vite tries to bundle `href="/"` as an asset (and fails the build). The social image is `public/og-image.webp` (a copy of the hero), kept at a stable path instead of a hashed build asset. The JSON-LD `Organization` mirrors the footer (email, Tlemcen address, Mon–Sun 9:00–18:00); the phone number is published in the footer but left out of the structured data until it is confirmed.

## Still needed from AXIONA

- Social media addresses, and Privacy Policy and Terms pages. Add them in `src/config.ts`; until then those footer items are not links.
- Confirmation of the phone number `+213 555 123 456`.
- The tagline: the site uses "Business Solutions" from the approved copy, while the logo file says "Business Scaling".

## The AI Advisor

It is a guided start to the request form, not a chatbot: it carries the chosen service and the visitor's words into the form. The approved text promises "expert advice instantly", so change that line or connect a real assistant before launch.
