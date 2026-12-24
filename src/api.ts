import type { Cell, SiteForm } from './form-model'

import { API_KEY, API_URL, CAP_ENDPOINT, FORM_ID } from './config'

/** Message is safe to show to a visitor. */
export class RequestError extends Error {}

async function call<T>(query: string, variables: Record<string, unknown>): Promise<T> {
  let response: Response
  try {
    response = await fetch(API_URL, {
      body: JSON.stringify({ query, variables }),
      headers: { 'content-type': 'application/json', 'x-iradable-key': API_KEY },
      credentials: 'omit',
      method: 'POST',
      signal: AbortSignal.timeout(20_000),
    })
  } catch {
    throw new RequestError('We could not reach the server. Check your connection and try again.')
  }
  const body = (await response.json().catch(() => null)) as { data?: T | null; errors?: Array<{ message?: string }> } | null
  if (response.status === 429) throw new RequestError('Too many requests. Please wait a minute and try again.')
  if (!response.ok || !body?.data || body.errors?.length) {
    console.error('Iradable request failed', query, response.status, body?.errors)
    throw new RequestError('Something went wrong and your request was not sent. Please try again.')
  }
  return body.data
}

export async function loadForm(): Promise<SiteForm> {
  return (await call<{ form: SiteForm }>('AppForm', { id: FORM_ID })).form
}

interface CapSolver { solve: () => Promise<{ token: string }> }

async function capToken(): Promise<string | undefined> {
  if (CAP_ENDPOINT === '') return undefined
  await import('@cap.js/widget').catch(() => null)
  const Cap = (window as unknown as { Cap?: new (options: { apiEndpoint: string }) => CapSolver }).Cap
  if (!Cap) throw new RequestError('The security check could not load. Please refresh the page.')
  return (await new Cap({ apiEndpoint: CAP_ENDPOINT }).solve()).token
}

export async function submitForm(cells: Cell[]): Promise<void> {
  const token = await capToken()
  await call('AppSubmitForm', { input: { cells, formId: FORM_ID, ...(token !== undefined && { capToken: token }) } })
}
