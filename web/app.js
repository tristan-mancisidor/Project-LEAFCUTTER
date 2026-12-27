import { trail } from './trail.js'

const key = location.hash.slice(1)
const $ = (id) => document.getElementById(id)
/** Builds an element. Text always goes in as text, never as HTML, because bills come from outside. */
const el = (tag, props = {}, ...kids) => {
  const e = Object.assign(document.createElement(tag), props)
  e.append(...kids.filter((k) => k != null && k !== false))
  return e
}
/** Shows hidden characters, because they can make an address look like another one. */
const clear = (s) => String(s).replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, '\ufffd')
let state, shown, busy = false
const walk = trail($('trail'))

async function call(path, body) {
  const res = await fetch(`/api/${path}`, { method: body ? 'POST' : 'GET', headers: { 'x-colony-key': key }, ...(body && { body: JSON.stringify(body) }) })
  const out = await res.json()
  if (!res.ok) throw new Error(out.error)
  return out
}
const oops = (e) => { $('oops').textContent = e.message }
async function send(path, body = {}) {
  if (busy) return
  busy = true
  $('oops').textContent = ''
  for (const b of document.querySelectorAll('button')) b.disabled = true
  walk.hurry()
  try { state = await call(path, body) } catch (e) { oops(e); state = await call('state').catch(() => state) }
  busy = false
  shown = undefined
  draw()
}
const button = (text, cls, onclick) => el('button', { textContent: text, className: cls, onclick })

function card(c) {
  const box = el('div', { className: 'card new' },
    el('p', { className: 'from', textContent: `The ${c.worker}` }), el('h1', { textContent: clear(c.question) }),
    el('ul', {}, ...c.facts.filter(Boolean).map((f) => el('li', { textContent: clear(f) }))))
  const say = (yes, fix) => send('answer', { id: c.id, hash: c.hash, yes, ...(fix && { fix }) })
  const acts = el('div', { className: 'acts' }, button(c.yes, 'go', () => say(true)), button(c.no, 'plain', () => {
    if (!c.fix) return say(false)
    acts.hidden = true
    // One mistake at a time. The first worker that went wrong misled the ones after it.
    const names = [...new Set(c.fix.map((f) => f.worker))]
    const who = el('select', { name: 'who' }, ...names.map((n) => el('option', { value: n, textContent: `the ${n}`, selected: n === c.worker })))
    const input = (f) => f.choices
      ? el('select', { name: f.name }, ...f.choices.map((o) => el('option', { value: o, textContent: o, selected: o === f.got })))
      : el('input', { name: f.name, value: f.got, maxLength: 500 })
    const fields = el('div')
    let inputs
    const show = () => {
      inputs = c.fix.filter((f) => f.worker === who.value).map((f) => ({ f, i: input(f) }))
      fields.replaceChildren(...inputs.map(({ f, i }) => el('label', { textContent: `The right ${f.name.replaceAll('_', ' ')}` }, i)))
    }
    who.onchange = show
    show()
    box.append(el('div', { className: 'fix' }, el('label', { textContent: 'Who went wrong first?' }, who), fields,
      el('div', { className: 'acts' }, button('Teach the team', 'go', () => {
        if (inputs.every(({ f, i }) => i.value === f.got)) return oops(new Error('Change the answer first, or choose “Just say no”.'))
        say(false, { worker: who.value, right: Object.fromEntries(inputs.map(({ i }) => [i.name, i.value])) })
      }), button('Just say no', 'plain', () => say(false)))))
    who.focus()
  }))
  const all = c.args && el('pre', { textContent: clear(Object.entries(c.args).map(([k, v]) => `${k}: ${v}`).join('\n')) })
  if (c.risky && all) box.append(all)
  box.append(acts)
  if (!c.risky && all) box.append(el('details', {}, el('summary', { textContent: 'See all of it' }), all))
  if (c.source) box.append(el('details', {}, el('summary', { textContent: 'See the original' }), el('pre', { textContent: c.source })))
  return box
}

function quiet(s) {
  const next = s.demo?.next
  const [title, text] = s.stopped ? ['Stopped.', 'Nobody works until you start them again.']
    : s.resting ? ['Resting.', 'The team used its tokens for today. It starts again tomorrow (UTC).']
    : s.waiting ? ['Working.', `${s.waiting} to go.`]
    : next === 'Monday' ? ['A new team.', `${s.workers.length} kinds of agent start work today. They know the job, but not your habits.`]
    : next ? ['All done.', `The team asked what it needed. ${next} is next.`]
    : s.demo ? ['A good week.', `${s.tasks} tasks, ${s.waste.length} mistakes, ${s.lessons.filter((l) => l.active).length} lessons.`]
    : ['All done.', 'Add files to colony/inbox for more work.']
  return el('div', { className: 'card new' }, el('h1', { textContent: title }), el('ul', {}, el('li', { textContent: text })),
    el('div', { className: 'acts' }, s.stopped ? button('Start', 'go', () => send('start'))  : !s.waiting && next && button(`Start ${next}`, 'go', () => send('day'))))
}

function draw() {
  const s = state
  // Keep the question that is on the screen, even when an older one comes in.
  const c = s.stopped ? undefined : s.cards.find((x) => x.hash === shown) ?? s.cards[0]
  const now = c ? c.hash : JSON.stringify([s.stopped, s.resting, s.waiting > 0, s.demo, s.tasks])
  if (now !== shown) { shown = now; $('now').replaceChildren(c ? card(c) : quiet(s)) }
  else if (!c && s.waiting) $('now').querySelector('li').textContent = quiet(s).querySelector('li').textContent
  walk.crowd(s.workers.reduce((n, w) => n + w.busy, 0))
  $('stop').hidden = s.stopped
  $('stop').disabled = false
  $('team').replaceChildren(...s.workers.map((w) => el('div', {}, el('h2', { textContent: w.name }), el('p', { textContent: w.job }),
    el('p', { className: 'level', textContent: `${w.level[0].toUpperCase()}${w.level.slice(1)}` }), el('p', { textContent: w.busy ? `${w.busy} at work, ${w.done} done` : `${w.done} done` }))))
  $('book').replaceChildren(...(s.lessons.length ? [el('h2', { textContent: 'What they learned' }), el('ul', {}, ...s.lessons.map((l) => {
    const tried = s.waste.find((m) => m.lesson === l.id)?.thrownOut.length
    return el('li', { className: l.active ? '' : 'off' }, el('div', {}, el('b', { textContent: l.text }),
      el('small', { textContent: `Tried on ${l.tested} cases${tried ? `, after ${tried} idea${tried > 1 ? 's' : ''} that did not work` : ''}.` })),
    l.active && button('Undo', 'plain', () => send('undo', { id: l.id })))
  }))] : []))
  $('whole').textContent = s.logBroken ? `This log was changed at line ${s.logBroken}.` : 'No line in this log was changed.'
  $('log').querySelector('ol').replaceChildren(...s.log.map((e) => el('li', { textContent: `${e.who} ${e.did}. ${e.detail}` })))
}

$('stop').onclick = () => { call('stop', {}).then((s) => { state = s; shown = undefined; draw() }, oops) }
async function poll() {
  if (!busy) try { const s = await call('state'); if (!busy) { state = s; draw() } } catch (e) { oops(e) }
  setTimeout(poll, state?.waiting ? 500 : 2000)
}
poll()
