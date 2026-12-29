/** The chat panel. The advisor itself is imported only when the visitor first opens it. */
import { renderHtml } from '@tanstack/markdown/html'

import type { AdvisorHooks, AdvisorSession } from './ai-advisor'
import { CONTACT_EMAIL } from './config'
import type { Lang } from './i18n'

const TEXT: Record<Lang, { greeting: string; ready: string; wait: string; loading: string; stopped: string; error: string }> = {
  en: { greeting: 'Hello, I am the AXIONA AI Advisor. Ask about our services, or tell me about your project and I will help fill in the request form.', ready: 'Your messages are processed in your browser. The request is only sent when you send the form.', wait: 'Please wait…', loading: 'You can already ask questions. The AI model is downloading…', stopped: 'Stopped.', error: `Sorry, something went wrong. Please use the form, or email ${CONTACT_EMAIL}.` },
  fr: { greeting: "Bonjour, je suis le conseiller IA d'AXIONA. Posez vos questions sur nos services ou décrivez votre projet, et je vous aide à remplir le formulaire.", ready: "Vos messages sont traités dans votre navigateur. La demande n'est envoyée que lorsque vous envoyez le formulaire.", wait: 'Veuillez patienter…', loading: 'Vous pouvez déjà poser vos questions. Le modèle d’IA se télécharge…', stopped: 'Arrêté.', error: `Une erreur est survenue. Utilisez le formulaire ou écrivez à ${CONTACT_EMAIL}.` },
  ar: { greeting: 'مرحباً، أنا مستشار AXIONA الذكي. اسألوني عن خدماتنا أو حدثوني عن مشروعكم وسأساعدكم في تعبئة نموذج الطلب.', ready: 'تُعالج رسائلكم داخل متصفحكم. لا يُرسل الطلب إلا عند إرسال النموذج.', wait: 'يرجى الانتظار…', loading: 'يمكنكم طرح أسئلتكم الآن. يجري تنزيل نموذج الذكاء الاصطناعي…', stopped: 'تم الإيقاف.', error: `حدث خطأ. يرجى استخدام النموذج أو مراسلتنا على ${CONTACT_EMAIL}.` },
}

export function initAdvisorChat(hooks: Pick<AdvisorHooks, 'fill' | 'onFormComplete'>): void {
  const $ = <T extends HTMLElement>(selector: string): T => document.querySelector<T>(selector)!
  const open = $<HTMLButtonElement>('#advisor-open')
  const panel = $('#advisor-chat')
  const form = $<HTMLFormElement>('#advisor-chat-form')
  const input = $<HTMLInputElement>('#advisor-chat-input')
  const sendButton = $<HTMLButtonElement>('#advisor-chat-send')
  const stop = $<HTMLButtonElement>('#advisor-chat-stop')
  const messages = $('#advisor-messages')
  const status = $('#advisor-status')
  const chips = $('#advisor-chat-chips')

  const pageLang = (): Lang => (document.documentElement.lang as Lang) || 'en'
  const text = () => TEXT[pageLang()] ?? TEXT.en
  let session: Promise<AdvisorSession> | null = null
  let abort: AbortController | null = null

  const addMessage = (role: 'user' | 'assistant', content: string): HTMLElement => {
    const bubble = document.createElement('div')
    bubble.className = `msg ${role}`
    bubble.dir = 'auto'
    if (role === 'assistant') bubble.innerHTML = renderHtml(content)
    else bubble.textContent = content
    messages.append(bubble)
    messages.scrollTop = messages.scrollHeight
    return bubble
  }

  const getSession = (): Promise<AdvisorSession> => {
    session ??= import('./ai-advisor').then(({ createAdvisorSession }) => {
      const created = createAdvisorSession({
        ...hooks,
        lang: pageLang,
        onMainModelReady: () => open.classList.add('main-ready'),
      })
      open.classList.add('ready')
      // Visitors who asked their browser to save data get the instant answers only.
      if (!(navigator as { connection?: { saveData?: boolean } }).connection?.saveData) {
        void created.loadModel(() => { status.textContent = text().loading }).then(() => { status.textContent = text().ready })
      }
      return created
    }).catch((error) => {
      session = null
      throw error
    })
    return session
  }

  const setOpen = (value: boolean): void => {
    panel.hidden = !value
    open.setAttribute('aria-expanded', String(value))
    if (!value) return
    if (!messages.childElementCount) addMessage('assistant', text().greeting)
    status.textContent ||= text().ready
    input.disabled = sendButton.disabled = false
    input.focus({ preventScroll: true })
    getSession().catch((error) => {
      console.error('AI advisor unavailable', error)
      status.textContent = text().error
    })
  }

  open.addEventListener('click', () => setOpen(panel.hidden === true))
  document.addEventListener('click', (event) => {
    if (!(event.target as Element).closest('[data-focus-advisor]')) return
    event.preventDefault()
    $('#advisor').scrollIntoView()
    setOpen(true)
  })
  stop.addEventListener('click', () => abort?.abort())
  chips.addEventListener('click', (event) => {
    const button = (event.target as Element).closest<HTMLButtonElement>('[data-chat-question]')
    if (!button || abort) return
    input.value = button.dataset.chatQuestion ?? ''
    form.requestSubmit()
  })

  form.addEventListener('submit', (event) => {
    event.preventDefault()
    const message = input.value.trim()
    if (message === '' || abort) return
    input.value = ''
    chips.hidden = true
    addMessage('user', message)
    const bubble = addMessage('assistant', '')
    const current = (abort = new AbortController())
    sendButton.disabled = true
    stop.hidden = false
    status.textContent = text().wait
    void (async () => {
      try {
        const advisor = await getSession()
        const reply = await advisor.send(message, () => undefined, current.signal)
        bubble.innerHTML = renderHtml(reply)
        status.textContent = text().ready
      } catch (error) {
        if (!current.signal.aborted) console.error('AI advisor reply failed', error)
        bubble.textContent = current.signal.aborted ? text().stopped : text().error
        status.textContent = ''
      } finally {
        abort = null
        sendButton.disabled = false
        stop.hidden = true
        messages.scrollTop = messages.scrollHeight
        // Do not pull focus back if the page just moved the visitor to the form.
        if (!document.activeElement?.closest('#request')) input.focus({ preventScroll: true })
      }
    })()
  })
}
