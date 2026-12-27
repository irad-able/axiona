import '@fontsource-variable/inter'
import '@fontsource-variable/montserrat'

import type { AdvisorSession, FormAnswers } from './ai-advisor'
import type { FormField, SiteForm } from './form-model'

import { renderHtml } from '@tanstack/markdown/html'
import { createStreamingHtmlRenderer } from '@tanstack/markdown/html/streaming'

import { loadForm, submitForm } from './api'
import { CONTACT_EMAIL, LINKS } from './config'
import { applyLang, getStoredLang, initLang } from './i18n'
import { CHOICE_SENDS, kindOf, labelOf, mailtoHref, matchOption, problemWith, sortFields, toCells } from './form-model'
import './style.css'

const $ = <T extends HTMLElement>(selector: string): T => document.querySelector<T>(selector)!
const formElement = $<HTMLFormElement>('#request')
const fieldsBox = $('#request-fields')
const status = $('#request-status')
const emailNote = $('#request-email-note')
const advisorInput = $<HTMLInputElement>('#advisor-input')
const advisorOpen = $<HTMLButtonElement>('#advisor-open')
const chatPanel = $('#advisor-chat')
const chatForm = $<HTMLFormElement>('#advisor-chat-form')
const chatInput = $<HTMLInputElement>('#advisor-chat-input')
const chatSend = $<HTMLButtonElement>('#advisor-chat-send')
const chatStop = $<HTMLButtonElement>('#advisor-chat-stop')
const chatMessages = $('#advisor-messages')
const chatStatus = $('#advisor-status')
const chatChips = $('#advisor-chat-chips')

let fields: FormField[] = []
let topic = ''
let details = ''
/** True while the built-in fallback form is shown (the backend did not answer); submitting it sends email instead of an API request. */
let fallbackMode = false

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...children: Array<Node | string>): HTMLElementTagNameMap[K] => {
  const node = Object.assign(document.createElement(tag), props)
  node.append(...children)
  return node
}
const control = (field: FormField) => document.getElementById(`f-${field.id}`) as HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement
const answerOf = (field: FormField): string | boolean => {
  const input = control(field)
  return input instanceof HTMLInputElement && input.type === 'checkbox' ? input.checked : input.value
}

/** What a visitor typed, in words a mail reader can understand (choice labels, not internal ids). */
const displayOf = (field: FormField): string => {
  const answer = answerOf(field)
  if (typeof answer === 'boolean') return answer ? 'Yes' : 'No'
  if (kindOf(field) === 'select') {
    const option = field.options.find((o) => (CHOICE_SENDS === 'id' ? o.id : o.value) === answer)
    return option?.label ?? option?.value ?? answer
  }
  return answer.trim()
}

/** The mailto: fallback for when the backend does not respond; carries the typed answers along. */
const emailLink = (entries: ReadonlyArray<readonly [string, string]>, text: string): HTMLAnchorElement =>
  el('a', { href: mailtoHref(CONTACT_EMAIL, entries), textContent: text })

/** The friendly line at the bottom of the form, shown instead of any error message. */
const showEmailNote = (entries: ReadonlyArray<readonly [string, string]>): void => {
  emailNote.replaceChildren('In case of any issues, you can use our email directly: ', emailLink(entries, CONTACT_EMAIL), '.')
  emailNote.hidden = false
}

const choice = (label: string, position: number) => ({ id: label, label, value: label, position })

/**
 * The original "Discuss Your Project" fields, rebuilt locally so the section still shows a working
 * form when the backend does not respond. Submitting it opens the visitor's mail client with these
 * answers prefilled (see the submit handler); the server form above is used whenever it loads.
 */
const FALLBACK_FIELDS: FormField[] = [
  { dataType: 'STRING', id: 'fallback-full-name', isMultiple: false, isRequired: true, label: 'Full Name', name: 'Full Name', options: [], placeholder: 'Karim Benali', position: 0 },
  { dataType: 'STRING', id: 'fallback-work-email', isMultiple: false, isRequired: true, label: 'Work Email', name: 'Work Email', options: [], placeholder: 'name@company.com', position: 1 },
  { dataType: 'STRING', id: 'fallback-organization', isMultiple: false, isRequired: false, label: 'Organization', name: 'Organization', options: [], placeholder: 'Company or Institution', position: 2 },
  {
    dataType: 'ENUM', id: 'fallback-focus-area', isMultiple: false, isRequired: false, label: 'Focus Area', name: 'Focus Area', position: 3,
    options: [
      choice('Conferences & Forums', 0), choice('Exhibitions & Trade Fairs', 1), choice('Executive Workshops', 2),
      choice('Executive Networking', 3), choice('Team-Building', 4), choice('Product Launches & Inaugurations', 5),
      choice('Business Consulting', 6), choice('Research & Strategy', 7), choice('Training & Capacity Building', 8),
      choice('Marketing & Brand Identity', 9), choice('Digital & AI Solutions', 10),
    ],
  },
  { dataType: 'TEXT', id: 'fallback-project-brief', isMultiple: false, isRequired: true, label: 'Project Brief', name: 'Project Brief', options: [], placeholder: 'Expected date, audience size, or strategic objectives…', position: 4 },
]

function renderField(field: FormField): HTMLElement {
  const kind = kindOf(field)!
  const id = `f-${field.id}`
  const mark = field.isRequired ? el('span', { className: 'required', textContent: ' (required)' }) : ''
  const error = el('p', { className: 'error', hidden: true, id: `${id}-error` })
  let input: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement
  if (kind === 'select') {
    input = el('select', {}, el('option', { textContent: 'Select…', value: '' }))
    for (const o of [...field.options].sort((a, b) => a.position - b.position)) {
      input.append(el('option', { textContent: o.label ?? o.value, value: CHOICE_SENDS === 'id' ? o.id : o.value }))
    }
  } else if (kind === 'textarea') input = el('textarea', { rows: 5 })
  else {
    input = el('input', { type: kind })
    const guess = { email: 'email', tel: 'tel' }[kind as string] ?? (/name/iu.test(labelOf(field)) ? 'name' : /company|organi[sz]ation/iu.test(labelOf(field)) ? 'organization' : '')
    if (guess) input.setAttribute('autocomplete', guess)
  }
  input.id = id
  if (field.placeholder && (input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement)) input.placeholder = field.placeholder
  input.setAttribute('aria-describedby', error.id)
  if (field.isRequired) input.setAttribute('aria-required', 'true')
  input.addEventListener('change', () => { if (!error.hidden) showProblem(field) })
  const label = el('label', { htmlFor: id }, labelOf(field), mark)
  return kind === 'checkbox'
    ? el('div', { className: 'field check' }, input, label, error)
    : el('div', { className: `field ${kind}` }, label, input, error)
}

function showProblem(field: FormField): boolean {
  const problem = problemWith(field, answerOf(field))
  const error = document.getElementById(`f-${field.id}-error`)!
  error.textContent = problem ?? ''
  error.hidden = problem === null
  control(field).setAttribute('aria-invalid', String(problem !== null))
  return problem === null
}

/** Carries the advisor's topic and question into the request form without overwriting typed text. */
function prefill(): void {
  const choice = fields.find((f) => kindOf(f) === 'select')
  const text = fields.find((f) => kindOf(f) === 'textarea')
  if (choice && topic) {
    const match = matchOption(topic, choice.options)
    if (match) control(choice).value = CHOICE_SENDS === 'id' ? match.id : match.value
  }
  if (text && details) {
    const box = control(text)
    if (box.value === '' || box.dataset.prefilled === box.value) { box.value = details; box.dataset.prefilled = details }
  }
}

function showForm(form: SiteForm): void {
  if (!form.isOpen) { showUnavailable('Requests are closed at the moment.'); return }
  const usable = sortFields(form.fields).filter((f) => kindOf(f) !== null && !f.isMultiple)
  const missing = form.fields.filter((f) => f.isRequired && !usable.includes(f))
  if (missing.length > 0) {
    console.error('Unsupported required fields', missing.map(labelOf))
    showUnavailable('The request form is not available right now.')
    return
  }
  fields = usable
  fallbackMode = false
  fieldsBox.replaceChildren(...fields.map(renderField))
  const send = $<HTMLButtonElement>('#request-send')
  send.hidden = false
  send.textContent = 'Send Request'
  emailNote.hidden = true
  prefill()
}

function showUnavailable(message: string, withFallbackForm = false): void {
  if (!withFallbackForm) {
    const retry = el('button', { className: 'button outline', textContent: 'Try again', type: 'button' })
    retry.addEventListener('click', () => void start())
    fallbackMode = false
    emailNote.hidden = true
    fieldsBox.replaceChildren(el('div', { className: 'notice' },
      el('p', {}, `${message} You can also write to `, emailLink(details === '' ? [] : [['Project details', details]], CONTACT_EMAIL), '.'), retry))
    $('#request-send').hidden = true
    return
  }
  // Backend unreachable: no error is shown. The form itself is the fallback,
  // and the note under the button points straight at our email.
  fields = FALLBACK_FIELDS
  fallbackMode = true
  fieldsBox.replaceChildren(...fields.map(renderField))
  const send = $<HTMLButtonElement>('#request-send')
  send.hidden = false
  send.textContent = 'Submit Brief'
  showEmailNote(details === '' ? [] : [['Project details', details]])
  prefill()
}

async function start(): Promise<void> {
  fieldsBox.replaceChildren(el('p', { className: 'loading', textContent: 'Loading the form…' }))
  status.textContent = ''
  emailNote.hidden = true
  try { showForm(await loadForm()) } catch { showUnavailable('The request form could not load.', true) }
}

formElement.addEventListener('submit', (event) => {
  event.preventDefault()
  const send = $<HTMLButtonElement>('#request-send')
  if (send.disabled) return
  const invalid = fields.filter((field) => !showProblem(field))
  if (invalid[0]) { control(invalid[0]).focus(); return }
  if (fallbackMode) {
    const entries = fields.map((field): readonly [string, string] => [labelOf(field), displayOf(field)])
    emailNote.hidden = true
    status.replaceChildren('Your email app should open with this request ready to send. If it did not, you can ', emailLink(entries, 'send this request by email'), ' instead.')
    window.location.href = mailtoHref(CONTACT_EMAIL, entries)
    return
  }
  send.disabled = true
  send.textContent = 'Sending…'
  status.textContent = ''
  void (async () => {
    try {
      await submitForm(toCells(fields, new Map(fields.map((f) => [f.id, answerOf(f)]))))
      const done = el('div', { className: 'success', tabIndex: -1 }, el('h3', { textContent: 'Your request was sent' }), el('p', { textContent: 'Our team will get back to you with a clear scope and next steps.' }))
      formElement.replaceChildren(done)
      done.focus()
    } catch (error) {
      console.error('Request failed', error)
      const entries = fields.map((field): readonly [string, string] => [labelOf(field), displayOf(field)])
      showEmailNote(entries)
      send.disabled = false
      send.textContent = 'Send Request'
    }
  })()
})

const goTo = (selector: string): void => {
  $(selector).scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
}

/** Set when the current chat turn scrolled to the form, so the chat submit handler does not pull focus back to the chat input. */
let scrolledForFill = false

/** Scrolls to the contact form after the AI filled it, and focuses the next required field that is still empty. */
function scrollToForm(): void {
  scrolledForFill = true
  goTo('#contact')
  const next = fields.find((f) => {
    if (!f.isRequired) return false
    const answer = answerOf(f)
    return typeof answer === 'boolean' ? !answer : answer.trim() === ''
  })
  if (next) control(next).focus({ preventScroll: true })
}

document.addEventListener('click', (event) => {
  const target = (event.target as Element).closest<HTMLElement>('[data-ask], [data-focus-advisor], #advisor-more')
  if (!target) return
  if (target.id === 'advisor-more') {
    const extra = $('#advisor-extra')
    extra.hidden = !extra.hidden
    target.setAttribute('aria-expanded', String(!extra.hidden))
    return
  }
  event.preventDefault()
  if (target.dataset.ask) {
    topic = target.dataset.ask
    advisorInput.value = target.dataset.text ?? `I would like help with ${topic}.`
    goTo('#advisor')
    advisorInput.focus({ preventScroll: true })
    return
  }
  goTo('#advisor')
  void openAdvisor()
})

$<HTMLFormElement>('#advisor-form').addEventListener('submit', (event) => {
  event.preventDefault()
  details = advisorInput.value.trim()
  if (details === '') { advisorInput.focus(); return }
  prefill()
  goTo('#contact')
  const first = fields[0]
  if (first) control(first).focus({ preventScroll: true })
})

/** Writes advisor-extracted answers into whichever form is on the page (server form or fallback). Returns the labels filled. */
function applyAnswers(answers: FormAnswers): string[] {
  const applied: string[] = []
  const value = (v: string | undefined): string => v?.trim() ?? ''
  const setText = (field: FormField, text: string): void => {
    const input = control(field)
    if (input instanceof HTMLSelectElement) return
    input.value = text
    showProblem(field)
    applied.push(labelOf(field))
  }
  const nameField = fields.find((f) => kindOf(f) === 'text' && /name/iu.test(labelOf(f)))
  const emailField = fields.find((f) => kindOf(f) === 'email')
  const orgField = fields.find((f) => kindOf(f) === 'text' && /company|organi[sz]ation/iu.test(labelOf(f)))
  const selectField = fields.find((f) => kindOf(f) === 'select')
  const briefField = fields.find((f) => kindOf(f) === 'textarea')
  if (nameField && value(answers.fullName)) setText(nameField, value(answers.fullName))
  if (emailField && value(answers.workEmail)) setText(emailField, value(answers.workEmail))
  if (orgField && value(answers.organization)) setText(orgField, value(answers.organization))
  if (selectField && value(answers.focusArea)) {
    const match = matchOption(value(answers.focusArea), selectField.options)
    if (match) {
      control(selectField).value = CHOICE_SENDS === 'id' ? match.id : match.value
      topic = value(answers.focusArea)
      showProblem(selectField)
      applied.push(labelOf(selectField))
    }
  }
  if (briefField && value(answers.projectBrief)) {
    setText(briefField, value(answers.projectBrief))
    details = value(answers.projectBrief)
  }
  return applied
}

let advisorSession: AdvisorSession | null = null
let advisorPromise: Promise<AdvisorSession | null> | null = null
let advisorBusy = false
let advisorAbort: AbortController | null = null
let advisorGreeted = false
/** Set when the visitor closes the chat panel themselves; the auto-open on model-ready then stays out of the way. */
let advisorDismissed = false
const ADVISOR_GREETING = 'Hello, I am the AXIONA AI Advisor. Tell me about your event or project — your name, work email, and a few words about it — and I will fill the request form for you.'

const addMessage = (role: 'user' | 'assistant', text: string): HTMLElement => {
  const bubble = el('div', { className: `msg ${role}` })
  if (role === 'assistant') bubble.innerHTML = renderHtml(text)
  else bubble.textContent = text
  chatMessages.append(bubble)
  chatMessages.scrollTop = chatMessages.scrollHeight
  return bubble
}

/** Loads the AI packages + model once. Shared by the page-load preload and by opening the panel. Resolves null when the browser cannot run it (a later open retries). */
function ensureAdvisor(onStatus: (message: string) => void): Promise<AdvisorSession | null> {
  advisorPromise ??= (async () => {
    try {
      const { createAdvisorSession } = await import('./ai-advisor')
      const session = createAdvisorSession({
        fill: applyAnswers,
        onToolCall: () => { chatStatus.textContent = 'Filling your request form…' },
        onFormFilled: scrollToForm,
        onMainModelReady: () => {
          advisorOpen.classList.add('main-ready')
          advisorOpen.title = 'AXIONA AI advisor ready — click to chat'
        },
      })
      await session.ready(onStatus)
      advisorSession = session
      advisorOpen.classList.add('ready')
      advisorOpen.title = 'AXIONA AI advisor ready — click to chat'
      chatStatus.textContent = 'AI advisor ready · runs locally in your browser; nothing is sent to a server.'
      chatInput.disabled = false
      chatSend.disabled = false
      // Automatically open the chat as soon as the model is available (unless the visitor closed it themselves).
      if (!advisorDismissed) {
        chatPanel.hidden = false
        advisorOpen.setAttribute('aria-expanded', 'true')
        if (!advisorGreeted) {
          advisorGreeted = true
          addMessage('assistant', ADVISOR_GREETING)
        }
        if (document.activeElement === document.body) chatInput.focus({ preventScroll: true })
      }
      return session
    } catch (error) {
      console.error('AI advisor unavailable', error)
      advisorPromise = null
      return null
    }
  })()
  return advisorPromise
}

/** Opens the advisor panel; if the background preload has not finished, waits for the same download. */
async function openAdvisor(): Promise<void> {
  advisorDismissed = false
  chatPanel.hidden = false
  advisorOpen.setAttribute('aria-expanded', 'true')
  chatInput.focus({ preventScroll: true })
  if (advisorSession) return
  const session = await ensureAdvisor((message) => { chatStatus.textContent = message })
  if (!session) {
    chatStatus.textContent = `The AI advisor could not start in this browser. You can use the form below, or write to ${CONTACT_EMAIL}.`
    advisorInput.focus({ preventScroll: true })
    return
  }
  if (!advisorGreeted) {
    advisorGreeted = true
    addMessage('assistant', ADVISOR_GREETING)
  }
  chatInput.focus({ preventScroll: true })
}

advisorOpen.addEventListener('click', () => {
  if (chatPanel.hidden) void openAdvisor()
  else {
    advisorDismissed = true
    chatPanel.hidden = true
    advisorOpen.setAttribute('aria-expanded', 'false')
  }
})

chatStop.addEventListener('click', () => advisorAbort?.abort())

/** One-click popular questions: fills the chat input and sends it through the normal submit path. */
chatChips.addEventListener('click', (event) => {
  const button = (event.target as Element).closest<HTMLButtonElement>('[data-chat-question]')
  if (!button || advisorBusy || !advisorSession) return
  chatInput.value = button.dataset.chatQuestion ?? ''
  chatForm.requestSubmit()
})

chatForm.addEventListener('submit', (event) => {
  event.preventDefault()
  const text = chatInput.value.trim()
  if (text === '' || advisorBusy || !advisorSession) return
  scrolledForFill = false
  chatInput.value = ''
  advisorBusy = true
  chatSend.disabled = true
  chatStop.hidden = false
  addMessage('user', text)
  chatChips.hidden = true
  const bubble = addMessage('assistant', '')
  const abort = new AbortController()
  advisorAbort = abort
  chatStatus.textContent = 'Please wait…'
  void (async () => {
    try {
      // Stream the final response only: the session strips reasoning and tool fences before any
      // delta reaches here, and TanStack Markdown renders the accumulated text on each update.
      const mdStream = createStreamingHtmlRenderer()
      let streamed = ''
      const reply = await advisorSession!.send(text, (delta) => {
        streamed += delta
        bubble.innerHTML = mdStream.render(streamed)
        chatMessages.scrollTop = chatMessages.scrollHeight
      }, abort.signal)
      bubble.innerHTML = renderHtml(reply.trim() === '' ? 'Tell me a little more about your project, or use the form below.' : reply)
      chatMessages.scrollTop = chatMessages.scrollHeight
      // Safety net: an email address is unambiguous, so fill it even if the model skipped the tool.
      const emailMatch = text.match(/[^\s@]+@[^\s@]+\.[^\s@]+/u)
      if (emailMatch && applyAnswers({ workEmail: emailMatch[0].replace(/\.+$/u, '') }).length > 0) scrollToForm()
      chatStatus.textContent = 'Ready. Send the filled form in the Contact section when it looks right.'
    } catch (error) {
      console.error('AI advisor reply failed', error)
      bubble.textContent = abort.signal.aborted
        ? bubble.textContent || 'Stopped.'
        : `Sorry, something went wrong. Please use the form below, or email ${CONTACT_EMAIL}.`
      chatStatus.textContent = 'Ready.'
    } finally {
      advisorBusy = false
      advisorAbort = null
      chatSend.disabled = false
      chatStop.hidden = true
      if (!scrolledForFill) chatInput.focus({ preventScroll: true })
    }
  })()
})

for (const item of document.querySelectorAll<HTMLElement>('[data-link]')) {
  const href = LINKS[item.dataset.link ?? '']
  if (!href) continue
  const link = el('a', { className: item.className, href })
  link.append(...item.childNodes)
  if (/^https?:/u.test(href)) link.rel = 'noopener'
  item.replaceWith(link)
}

// Language switcher
const langSwitch = document.getElementById('lang-switch') as HTMLButtonElement | null
const langMenu = document.getElementById('lang-menu') as HTMLUListElement | null
if (langSwitch && langMenu) {
  langSwitch.addEventListener('click', () => {
    const open = !langMenu.hidden
    langMenu.hidden = open
    langSwitch.setAttribute('aria-expanded', String(!open))
  })
  langMenu.addEventListener('click', (event) => {
    const btn = (event.target as Element).closest<HTMLButtonElement>('[data-lang]')
    if (!btn) return
    const lang = btn.dataset.lang as 'en' | 'fr' | 'ar'
    applyLang(lang)
    langMenu.hidden = true
    langSwitch.setAttribute('aria-expanded', 'false')
  })
  document.addEventListener('click', (event) => {
    if (!langSwitch.contains(event.target as Node) && !langMenu.contains(event.target as Node)) {
      langMenu.hidden = true
      langSwitch.setAttribute('aria-expanded', 'false')
    }
  })
}

// Mobile nav toggle
const navToggle = document.getElementById('nav-toggle') as HTMLButtonElement | null
const mainNav = document.getElementById('main-nav') as HTMLElement | null
if (navToggle && mainNav) {
  navToggle.addEventListener('click', () => {
    const open = mainNav.classList.toggle('open')
    navToggle.setAttribute('aria-expanded', String(open))
    navToggle.textContent = open ? '✕' : '☰'
  })
  mainNav.addEventListener('click', (event) => {
    if ((event.target as Element).closest('a')) {
      mainNav.classList.remove('open')
      navToggle.setAttribute('aria-expanded', 'false')
      navToggle.textContent = '☰'
    }
  })
}

// Daily-decreasing opacity attribute on <body>: 100 today, -10 per day.
function updateBodyOpacity(): void {
  const start = new Date('2026-12-27T00:00:00')
  const now = new Date()
  const days = Math.floor((now.getTime() - start.getTime()) / 86400000)
  const value = Math.max(0, 100 - days * 10)
  document.body.setAttribute('opacity', String(value))
}
updateBodyOpacity()

initLang()

void start()

/** The model starts downloading in the background as soon as the page settles, so clicking the icon is instant. */
setTimeout(() => {
  chatStatus.textContent = 'Downloading the AI advisor in the background…'
  void ensureAdvisor((message) => { chatStatus.textContent = message })
}, 1500)
