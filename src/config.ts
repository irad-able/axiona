/** Public settings of the site. */
export const FORM_ID: string = import.meta.env.VITE_FORM_ID || '01a2a455-3998-765c-b096-ed4656a044bd'
/** Iradable public API, for example https://www.iradable.com/public/graphql */
export const API_URL: string = import.meta.env.VITE_API_URL || '/public/graphql'
/** Publishable key (irapk_...). It is public and only works on the websites listed for it. */
export const API_KEY: string = import.meta.env.VITE_IRADABLE_KEY || ''
export const CAP_ENDPOINT: string = import.meta.env.VITE_CAP_ENDPOINT || ''
/** Where the mailto: fallback sends the request when the backend does not respond. */
export const CONTACT_EMAIL: string = import.meta.env.VITE_CONTACT_EMAIL || 'contact@axiona-hub.com'

/** Fill these in to turn the footer items into links. Empty items are shown without a link. */
export const LINKS: Record<string, string> = {
  instagram: '',
  linkedin: '',
  privacy: '',
  terms: '',
  x: '',
  youtube: '',
}
