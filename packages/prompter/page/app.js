// @ts-check
/**
 * The screen. The server decides what is OK; this file shows it and sends the
 * microphone. Whatever comes from the server is set as text, never as HTML.
 */
import { listMicrophones, openMicrophone, peakOf } from './microphone.js'

/**
 * @import { DirectorNote, Moment } from '../../../contracts/bloopers/bloopers.ts'
 * @import { Box, FromPage, ToPage } from '../src/types.ts'
 * @import { Microphone } from './microphone.js'
 */
/** @template {ToPage['type']} T @typedef {Extract<ToPage, { type: T }>} Message */

/** An element of index.html, whatever it is. @param {string} id @returns {any} */
const $ = (id) => document.getElementById(id)

const WORDS = { listening: 'Ti ascolto', ending: 'Un attimo…', ok: 'OK', 'not-ok': 'NON OK', lost: 'NON TI ASCOLTO' }
const KINDS = { stumble: 'Da riascoltare', repetition: 'Ripetizione', note: 'La tua nota' }
const VERDICTS = { keep: 'Da tenere', drop: 'Da eliminare' }
const ADVICE = { keep: 'Tieni', redo: 'Rifai', decide: 'Decidi', blooper: 'Blooper' }
const FIRST_NOTES = 3

/** Below this a microphone gives nothing at all: even a quiet room is louder. */
const SILENCE = 0.0005
const DEAF_AFTER = 4_000
/** How long the page says that it did not hear for a while. */
const GAP_SHOWN = 20_000

/** By the name the browser gives the error. @type {Record<string, string>} */
const MICROPHONE_ERRORS = {
  NotAllowedError: 'Il browser non può usare il microfono. Consentilo dall’icona accanto all’indirizzo della pagina e, sul Mac, in Impostazioni di Sistema › Privacy e sicurezza › Microfono. Poi riprova.',
  NotFoundError: 'Non trovo nessun microfono. Collegane uno e riprova.',
  OverconstrainedError: 'Il microfono scelto non c’è più. Scegline un altro.',
  NoMicrophones: 'Questo browser non dà accesso al microfono. Apri la pagina con Chrome, Edge, Safari o Firefox.',
  NotReadableError: 'Un’altra app sta usando il microfono. Chiudila e riprova.',
}

/** @type {WebSocket} */
let socket
/** setup → loading → recording → ending → after; `lost` when the server goes away in between. */
let phase = 'setup'
/** @type {Microphone | null} */
let microphone = null
/** One at a time: a second request waits for the first, so no microphone stays open behind. */
let opening = Promise.resolve(false)
/** @type {WakeLockSentinel | null | undefined} */
let wakeLock = null
/** By the wall clock, which goes on while the computer sleeps, as the times of the moments do. */
let startedAt = 0
let heardAt = 0
let problem = ''
/** The seconds not heard in this take, the last time and in all. */
let gap = { last: 0, all: 0, at: -GAP_SHOWN }
/** The draft the take goes to; null in a trial. @type {string | null} */
let saving = null

connect()
watchMicrophones()

// The server

function connect() {
  socket = new WebSocket(`ws://${location.host}/listen`)
  socket.binaryType = 'arraybuffer'
  socket.onmessage = ({ data }) => receive(JSON.parse(data))
  socket.onclose = () => {
    $('start').disabled = true
    show($('link'), 'Il prompter non risponde. Riavvialo dal terminale: questa pagina si ricollega da sola.')
    if (phase === 'loading') toSetup()
    if (phase === 'recording' || phase === 'ending') lose()
    if (!$('directing').hidden) show($('directing'), 'Il prompter si è chiuso prima della risposta del regista.')
    setTimeout(connect, 1_500)
  }
}

/** @param {FromPage | Int16Array<ArrayBuffer>} message */
function send(message) {
  if (socket.readyState === WebSocket.OPEN) socket.send(message instanceof Int16Array ? message : JSON.stringify(message))
}

/** @param {ToPage} message */
function receive(message) {
  switch (message.type) {
    case 'ready': return ready(message)
    case 'loading': return loading(message)
    case 'started': return started(message)
    case 'box': return phase === 'recording' && showBox(message.box)
    case 'pace': return phase === 'recording' && showPace(message)
    case 'reminder': return void $('reminder').classList.toggle('away', !message.shown)
    case 'gap': return missed(message)
    case 'finished': return finished(message)
    case 'directing': return directing(message)
    case 'director': return directed(message)
    case 'error': return failed(message)
  }
}

/** @param {Message<'error'>} message */
function failed({ message }) {
  if (phase === 'recording' || phase === 'ending') {
    problem = message
    return showAlarm()
  }
  if (phase === 'after') {
    $('director-notes').hidden = true
    problem = [problem, message].filter(Boolean).join('\n')
    return show($('after-error'), problem)
  }
  if (phase === 'loading') toSetup()
  show($('start-error'), message)
}

// Before the take

/** @param {Message<'ready'>} message */
function ready({ folder, drafts, agent }) {
  const chosen = $('draft').value
  const [placeholder, trial] = [$('draft').options[0], $('draft').querySelector('[value=trial]')]
  $('draft').replaceChildren(placeholder, ...drafts.map(({ id, title }) => new Option(title || id, `draft:${id}`)), trial)
  $('draft').value = [...$('draft').options].some(({ value }) => value === chosen) ? chosen : ''

  $('no-drafts').hidden = drafts.length > 0
  $('no-drafts').textContent = folder === null
    ? 'Non so dove sono le bozze: riavvia il prompter con --content=<cartella dei contenuti>.'
    : `Nessuna bozza in ${folder}. Una bozza è una cartella con dentro copy.json.`

  $('director').disabled = agent === null
  $('director-hint').textContent = agent === null
    ? 'Nessun agente configurato: per avere il regista riavvia con --agent=claude.'
    : `Se lo accendi, a fine ripresa il testo di quello che hai detto, la bozza e le regole del progetto vanno al servizio di ${agent}. L’audio mai.`
  $('link').hidden = true
  $('start').disabled = false
}

$('draft').addEventListener('change', () => ($('draft-error').hidden = true))
$('allow').addEventListener('click', () => useMicrophone($('microphone').value))
$('microphone').addEventListener('change', () => useMicrophone($('microphone').value))

$('form').addEventListener('submit', async (/** @type {SubmitEvent} */ event) => {
  event.preventDefault()
  $('start-error').hidden = true
  const draft = $('draft').value
  if (!draft) {
    $('draft-error').hidden = false
    return $('draft').focus()
  }
  if (phase !== 'setup') return
  phase = 'loading'
  $('start').hidden = true
  $('loading').hidden = false
  $('loading-text').textContent = 'Preparo l’ascolto…'
  $('loading-bar').removeAttribute('value')
  await opening
  if (!microphone && !(await useMicrophone($('microphone').value))) return toSetup()
  if (phase !== 'loading') return
  send({ type: 'start', draft: draft === 'trial' ? null : draft.slice('draft:'.length), director: $('director').checked })
})

/** @param {Message<'loading'>} message */
function loading({ what, done, total }) {
  if (phase !== 'loading') return
  const share = total > 0 ? Math.min(1, done / total) : null
  $('loading-text').textContent = share === null ? `Preparo l’ascolto: ${what}` : `Preparo l’ascolto: ${what}, ${Math.floor(share * 100)}%`
  if (share === null) $('loading-bar').removeAttribute('value')
  else $('loading-bar').value = share
}

function toSetup() {
  phase = 'setup'
  $('start').hidden = false
  $('loading').hidden = true
  goTo('setup')
}

// The microphone

/** Opens the microphone chosen, in place of the one in use. False, with the reason on the page, when it cannot. @param {string} deviceId */
function useMicrophone(deviceId) {
  opening = opening.then(() => switchMicrophone(deviceId))
  return opening
}

/** @param {string} deviceId */
async function switchMicrophone(deviceId) {
  $('microphone-error').hidden = true
  $('allow').disabled = true
  await microphone?.close()
  microphone = null
  try {
    if (!navigator.mediaDevices) throw new DOMException('no access to microphones', 'NoMicrophones')
    microphone = await openMicrophone(deviceId, { heard, lost: microphoneLost })
    localStorage.setItem('microphone', microphone.deviceId)
    await fillMicrophones(microphone.deviceId)
    return true
  } catch (error) {
    console.error(error)
    show($('microphone-error'), MICROPHONE_ERRORS[/** @type {Error} */ (error).name] ?? 'Il microfono non si apre. Scegline un altro, o ricarica la pagina e riprova.')
    return false
  } finally {
    $('allow').disabled = false
    $('allow').hidden = microphone !== null
    $('setup-meter').hidden = microphone === null
  }
}

/** A microphone already allowed opens by itself, so its level shows before the take. */
async function watchMicrophones() {
  if (!navigator.mediaDevices) return
  navigator.mediaDevices.addEventListener('devicechange', () => microphone && fillMicrophones(microphone.deviceId))
  const known = await listMicrophones()
  if (known.length === 0) return
  const last = localStorage.getItem('microphone') ?? ''
  await useMicrophone(known.some(({ deviceId }) => deviceId === last) ? last : '')
}

/** @param {string} current */
async function fillMicrophones(current) {
  const microphones = await listMicrophones()
  if (microphones.length === 0) return
  $('microphone').replaceChildren(...microphones.map(({ deviceId, label }) => new Option(label, deviceId)))
  $('microphone').value = current
  $('microphone').disabled = false
}

/** @param {Int16Array<ArrayBuffer>} samples */
function heard(samples) {
  const peak = peakOf(samples)
  if (peak >= SILENCE) heardAt = performance.now()
  // From -60 decibels, the hush of a room, to 0.
  const level = peak > 0 ? Math.max(0, 1 + Math.log10(peak) / 3) : 0
  $(phase === 'recording' ? 'meter' : 'setup-meter').style.setProperty('--level', level.toFixed(2))
  if (phase === 'recording') send(samples)
}

function microphoneLost() {
  microphone = null
  $('allow').hidden = false
  $('setup-meter').hidden = true
  if (phase === 'recording') showEar()
  else show($('microphone-error'), 'Il microfono si è scollegato. Ricollegalo o scegline un altro.')
}

// During the take

/** @param {Message<'started'>} message */
function started(message) {
  phase = 'recording'
  saving = message.saving
  problem = ''
  startedAt = Date.now()
  heardAt = performance.now()
  gap = { last: 0, all: 0, at: -GAP_SHOWN }
  $('saving').textContent = saving === null ? 'Prova: non salvo niente' : `Salvo in «${saving}»`
  $('end').textContent = 'Ho finito'
  $('end').disabled = false
  $('reminder').classList.add('away')
  $('speed').textContent = '–'
  for (const band of $('pace').querySelectorAll('li')) band.classList.remove('now')
  showBox({ state: 'idle' })
  goTo('recording')
  tick()
  stayAwake()
}

/** The clock, and whether the microphone still gives anything. */
function tick() {
  if (phase !== 'recording') return
  $('clock').textContent = clock((Date.now() - startedAt) / 1_000)
  showEar()
  setTimeout(tick, 250)
}

function showEar() {
  const deaf = microphone === null || performance.now() - heardAt > DEAF_AFTER
  $('listening').dataset.ear = deaf ? 'deaf' : 'on'
  setText($('ear-text'), deaf ? 'Non sento niente' : 'In ascolto')
  if (deaf) $('meter').style.setProperty('--level', 0)
  showAlarm(deaf)
}

function showAlarm(deaf = $('listening').dataset.ear === 'deaf') {
  const silent = microphone === null
    ? 'Il microfono si è scollegato: chiudi la ripresa e ricollegalo.'
    : 'Dal microfono non arriva niente: controlla che non sia spento o in muto.'
  const missing = performance.now() - gap.at < GAP_SHOWN ? `Per ${seconds(gap.last)} non ti ho sentito: quella parte non è controllata.` : ''
  const text = [deaf && phase === 'recording' ? silent : '', missing, problem].filter(Boolean).join(' ')
  $('alarm').hidden = text === ''
  setText($('alarm'), text)
}

/** @param {Message<'gap'>} message */
function missed({ seconds }) {
  gap = { last: seconds, all: gap.all + seconds, at: performance.now() }
  if (phase === 'recording') showAlarm()
}

/** @param {Box | { state: 'ending' | 'lost' }} box */
function showBox(box) {
  const state = box.state === 'idle' || box.state === 'speaking' ? 'listening' : box.state
  $('box').dataset.state = state === 'ending' ? 'listening' : state
  setText($('word'), WORDS[state])
  $('doubts').hidden = state !== 'not-ok' && state !== 'lost'
  $('again').hidden = box.state !== 'not-ok' || !box.from
  if (box.state === 'lost') $('doubts').textContent = `Il prompter si è chiuso: riavvialo dal terminale.${saving === null ? '' : ' I momenti già segnati sono nella bozza.'}`
  if (box.state === 'not-ok') {
    $('doubts').textContent = box.words.slice(0, 5).join(' · ') + (box.words.length > 5 ? ' …' : '')
    $('from').textContent = `${box.from}…`
  }
  fit()
}

/** Shrinks the words until they fit: how many there are is up to the take. */
function fit() {
  const box = $('box')
  let size = 1
  do box.style.setProperty('--fit', size.toFixed(2))
  while (box.scrollHeight > box.clientHeight && (size -= 0.08) > 0.4)
}
addEventListener('resize', () => phase === 'recording' && fit())

/** @param {Message<'pace'>} message */
function showPace({ wordsPerSecond, band }) {
  $('speed').textContent = wordsPerSecond.toLocaleString('it-IT', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
  for (const item of $('pace').querySelectorAll('li')) item.classList.toggle('now', item.dataset.band === band)
}

function lose() {
  phase = 'lost'
  showBox({ state: 'lost' })
  $('reminder').classList.add('away')
  $('listening').dataset.ear = 'deaf'
  $('ear-text').textContent = 'Scollegato'
  $('meter').style.setProperty('--level', 0)
  $('alarm').hidden = true
  $('end').textContent = 'Torna all’inizio'
  $('end').disabled = false
  sleepAgain()
}

$('end').addEventListener('click', () => {
  if (phase === 'lost') return toSetup()
  phase = 'ending'
  $('end').disabled = true
  $('reminder').classList.add('away')
  showBox({ state: 'ending' })
  $('ear-text').textContent = 'Chiudo la ripresa'
  $('meter').style.setProperty('--level', 0)
  send({ type: 'end' })
})

$('fullscreen').hidden = !document.fullscreenEnabled
$('fullscreen').addEventListener('click', () => {
  if (document.fullscreenElement) document.exitFullscreen()
  else document.documentElement.requestFullscreen()
})

async function stayAwake() {
  // Refused on a low battery, or missing: the take goes on all the same.
  wakeLock = await navigator.wakeLock?.request('screen').catch(() => null)
}

function sleepAgain() {
  wakeLock?.release()
  wakeLock = null
}
// The browser drops the lock whenever the page is hidden.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && phase === 'recording') stayAwake()
})

// After the take

/** @param {Message<'finished'>} message */
function finished({ moments, unsaved }) {
  phase = 'after'
  sleepAgain()
  const length = clock((Date.now() - startedAt) / 1_000)
  $('summary').textContent = saving === null ? `Durata ${length}. Era una prova: niente è stato salvato.` : `Durata ${length}, nella bozza «${saving}».`
  const [lost, them] = unsaved === 1 ? ['1 momento non è', 'Lo'] : [`${unsaved} momenti non sono`, 'Li']
  problem = [
    problem,
    gap.all > 0 && `In tutto non ti ho sentito per ${seconds(gap.all)}: lì non ho controllato niente.`,
    unsaved > 0 && `${lost} nella bozza. ${them} trovi solo in questa pagina: copia quello che ti serve prima di chiuderla.`,
  ].filter(Boolean).join('\n')
  $('after-error').hidden = problem === ''
  $('after-error').textContent = problem
  $('director-notes').hidden = true
  $('no-moments').hidden = moments.length > 0
  $('moments').hidden = moments.length === 0
  $('moments').replaceChildren(...moments.map((moment) => momentLine(moment, moments)))
  goTo('after')
}

/** @param {Moment} moment @param {Moment[]} moments */
function momentLine(moment, moments) {
  const { kind, session, said } = moment
  const text = element('span', '', `«${said}»`)
  if (kind === 'stumble') {
    const repeated = moments.find(({ id }) => id === moment.repeated_by)
    const doubts = moment.words.length > 0 ? `Parole dubbie: ${moment.words.join(', ')}.` : ''
    text.append(element('span', 'aside', [doubts, repeated && `Ridetta bene a ${clock(repeated.session[0])}.`].filter(Boolean).join(' ')))
  }
  if (kind === 'note' && moment.verdict) text.append(element('span', 'aside', VERDICTS[moment.verdict]))
  const line = element('li', '', element('span', 'when', clock(session[0])), element('span', 'label', KINDS[kind]), text)
  line.dataset.kind = kind
  return line
}

/** @param {Message<'directing'>} message */
function directing({ agent }) {
  $('director-notes').hidden = false
  $('director-title').textContent = `Il regista (${agent})`
  show($('directing'), 'Sta leggendo la ripresa…')
  $('first-notes').replaceChildren()
  $('other-notes').replaceChildren()
  $('other-notes').hidden = $('show-all').hidden = true
}

/** @param {Message<'director'>} message */
function directed({ notes }) {
  $('directing').hidden = notes.length > 0
  $('directing').textContent = 'Niente da segnalare.'
  $('first-notes').replaceChildren(...notes.slice(0, FIRST_NOTES).map(noteLine))
  $('other-notes').replaceChildren(...notes.slice(FIRST_NOTES).map(noteLine))
  $('show-all').hidden = notes.length <= FIRST_NOTES
  $('show-all').textContent = `Mostra tutto (${notes.length})`
  $('show-all').setAttribute('aria-expanded', 'false')
}

/** @param {DirectorNote} note */
function noteLine({ kind, places, text }) {
  const when = places.map(({ session }) => clock(session[0])).join(' · ')
  const line = element('li', '', element('span', '', element('span', 'kind', ADVICE[kind]), element('span', 'when', when)), element('span', '', text))
  line.dataset.kind = kind
  return line
}

$('show-all').addEventListener('click', () => {
  const shown = $('other-notes').hidden
  $('other-notes').hidden = !shown
  $('show-all').setAttribute('aria-expanded', String(shown))
  $('show-all').textContent = shown ? 'Mostra solo i primi' : `Mostra tutto (${$('first-notes').children.length + $('other-notes').children.length})`
})

$('again-button').addEventListener('click', () => {
  // Sending the text away is a choice of each take.
  $('director').checked = false
  $('start-error').hidden = true
  toSetup()
})

// Small things

/** @param {'setup' | 'recording' | 'after'} screen */
function goTo(screen) {
  document.body.dataset.screen = screen
  for (const name of ['setup', 'recording', 'after']) $(name).hidden = name !== screen
  $(screen).querySelector('h1')?.focus()
}

/** @param {string} tag @param {string} className @param {(string | Node)[]} content */
function element(tag, className, ...content) {
  const made = document.createElement(tag)
  if (className) made.className = className
  made.append(...content)
  return made
}

/** @param {HTMLElement} node @param {string} text */
function show(node, text) {
  node.textContent = text
  node.hidden = false
}

/** Only when it changes, so a screen reader does not repeat it. @param {HTMLElement} node @param {string} text */
function setText(node, text) {
  if (node.textContent !== text) node.textContent = text
}

/** @param {number} count */
function seconds(count) {
  return count === 1 ? '1 secondo' : `${count} secondi`
}

/** @param {number} seconds */
function clock(seconds) {
  return `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`
}
