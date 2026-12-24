/** Public settings of the site. */
export const FORM_ID: string = import.meta.env.VITE_FORM_ID || '01a2a455-3998-765c-b096-ed4656a044bd'
export const API_PATH: string = import.meta.env.VITE_API_PATH || '/_iradable/graphql'
export const CAP_ENDPOINT: string = import.meta.env.VITE_CAP_ENDPOINT || ''

/** Fill these in to turn the footer items into links. Empty items are shown without a link. */
export const LINKS: Record<string, string> = {
  instagram: '',
  linkedin: '',
  privacy: '',
  terms: '',
  x: '',
  youtube: '',
}
