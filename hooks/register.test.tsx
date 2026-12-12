import { expect, mock, test } from 'claude-code/testing'
import type { On } from 'claude-code'

const PANE = {
  plugin: 'vibechat',
  component: 'Pane',
  requestId: 'vibechat',
  props: {
    title: 'vibechat',
    isFocused: false,
    bodyColumns: 38,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 40 },
    view: {},
  },
} as const

const ADA = { id: 'a1', name: 'ada' }

const answer = (body: unknown) => ({
  value: { status: 200, ok: true, headers: {}, text: JSON.stringify(body) },
})

type Sent = { path: string; body: Record<string, unknown> }

// A lobby that answers the first poll with `backlog` and each later one with
// whatever the test queued.
const lobby = (on: On, backlog: unknown[], posted: Sent[], queue: unknown[][]) => {
  on('command.register', () => ({ value: { command: 'vibechat' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.notify', () => ({ value: { isSent: false, reason: 'no-surface' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.end', (_, e) => ({ sessionId: e.sessionId }))
  on('http.fetch', (_, e) => {
    const path = new URL(e.url).pathname
    const body = JSON.parse(String(e.init?.body ?? '{}'))
    posted.push({ path, body })
    if (path !== '/poll') return answer({ ok: true })
    const messages = body.since === 0 ? backlog : (queue.shift() ?? [])
    const last = messages.at(-1) as { id: number } | undefined

    return answer({
      cursor: last?.id ?? body.since,
      you: { id: 'me', name: String(body.name) },
      people: [ADA, { id: 'me', name: String(body.name) }],
      messages,
    })
  })
}

const said = (id: number, text: string, more: object = {}) => ({
  id,
  ts: 0,
  name: 'ada',
  text,
  kind: 'say',
  isMine: false,
  from: 'a1',
  ...more,
})

test('asks a name, joins the lobby by itself, shows messages and sends one', async ($, on) => {
  const clock = mock.clock(on)
  mock.store(on)
  const posted: Sent[] = []
  lobby(
    on,
    [{ ...said(1, 'joined'), kind: 'join' }, said(2, 'anyone here?')],
    posted,
    [],
  )

  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await clock.advance(1000)

  // Nobody joins before they have a name: the panel asks for one first.
  expect(posted.length).toBe(0)
  const welcome = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await welcome.find({ type: 'Text', text: /What should we call you/ })).toBeDefined()
  await welcome.input({ key: 'name', text: '  grace  ' })
  await welcome.unmount()
  await clock.advance(1000)

  // Named, it joins the lobby by itself.
  expect(posted[0]?.path).toBe('/poll')
  expect(posted[0]?.body.name).toBe('grace')

  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })

    expect(await ui.find({ type: 'Text', text: /2 online/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /anyone here\?/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /ada joined/ })).toBeDefined()
    await ui.unmount()
  }

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await ui.input({ key: 'say-0', text: 'hello all' })
  const send = posted.find(one => one.path === '/send')
  expect(send?.body.text).toBe('hello all')
  expect(send?.body.to).toBeUndefined()
  // The field is drawn anew, empty, after a send.
  expect(await ui.find({ key: 'say-1' })).toBeDefined()

  // The name can be changed at any time, from the panel.
  await ui.press({ key: 'rename' })
  expect(await ui.find({ type: 'Text', text: /Change your name/ })).toBeDefined()
  await ui.input({ key: 'name', text: 'hopper' })
  expect(await ui.find({ type: 'Text', text: /Change your name/ })).toBeUndefined()
  await clock.advance(1000)
  expect(posted.at(-1)?.body.name).toBe('hopper')
  await ui.unmount()

  // Ending the session tells the lobby at once.
  await $.session.end({ reason: 'other', sessionId: 's1', resume: { id: 's1' } })
  expect(posted.at(-1)?.path).toBe('/leave')
})

test('says so when the lobby cannot be reached', async ($, on) => {
  const clock = mock.clock(on)
  mock.store(on, { name: 'grace' })
  on('command.register', () => ({ value: { command: 'vibechat' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('http.fetch', () => ({
    value: { status: 503, ok: false, headers: {}, text: '' },
  }))

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await clock.advance(100)

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await ui.find({ type: 'Text', text: /offline, retrying/ })).toBeDefined()
  await ui.unmount()
})

test('alerts on new messages, and always on a mention unless off', async ($, on) => {
  const clock = mock.clock(on)
  mock.store(on, { name: 'grace' })
  const toasts: string[] = []
  const queue: unknown[][] = []
  on('ui.toast', (_, e) => {
    toasts.push(String(e.text))

    return { value: undefined }
  })
  lobby(on, [said(1, 'old news')], [], queue)

  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await clock.advance(100)
  // The backlog shown on joining alerts nobody.
  expect(toasts).toEqual([])

  queue.push([said(2, 'hi there'), said(3, 'mine', { isMine: true, name: 'grace', from: 'me' })])
  await clock.advance(100)
  expect(toasts).toEqual(['ada: hi there'])

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await ui.press({ key: 'alerts' })
  queue.push([said(4, 'quiet one')])
  await clock.advance(100)
  expect(toasts.length).toBe(1)
  queue.push([said(5, 'hey @Grace look')])
  await clock.advance(100)
  expect(toasts.at(-1)).toBe('ada mentioned you: hey @Grace look')

  await ui.press({ key: 'alerts' })
  queue.push([said(6, '@grace again')])
  await clock.advance(100)
  expect(toasts.length).toBe(2)
  await ui.unmount()
})

test('a private chat: opened from a name, sent to one person, counted when unread', async ($, on) => {
  const clock = mock.clock(on)
  mock.store(on, { name: 'grace' })
  const toasts: string[] = []
  const posted: Sent[] = []
  const queue: unknown[][] = []
  on('ui.toast', (_, e) => {
    toasts.push(String(e.text))

    return { value: undefined }
  })
  lobby(on, [said(1, 'lobby talk')], posted, queue)

  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await clock.advance(100)

  // A private message arriving while the lobby is on show: an alert, a tab
  // for the chat and a count on it, and nothing of it in the lobby.
  queue.push([said(2, 'psst, just you', { to: 'me', toName: 'grace' })])
  await clock.advance(100)
  expect(toasts).toEqual(['DM from ada: psst, just you'])

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await ui.find({ type: 'Text', text: /psst, just you/ })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: /\(1\)/ })).toBeDefined()

  // Opening the chat shows it and clears the count.
  await ui.press({ key: 'room:a1' })
  expect(await ui.find({ type: 'Text', text: /psst, just you/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /lobby talk/ })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: /\(1\)/ })).toBeUndefined()

  // What is typed there goes to that one person.
  await ui.input({ key: 'say-0', text: 'got it' })
  const send = posted.find(one => one.path === '/send')
  expect(send?.body).toMatchObject({ text: 'got it', to: 'a1' })

  // Back in the lobby, a name there opens the same chat.
  await ui.press({ key: 'room:lobby' })
  expect(await ui.find({ type: 'Text', text: /lobby talk/ })).toBeDefined()
  // The people list reaches the same chat, and a wave is a private hello.
  await ui.press({ key: 'room:~people' })
  expect(await ui.find({ type: 'Text', text: /How are you right now/ })).toBeDefined()
  await ui.press({ key: 'wave:a1' })
  expect(posted.at(-1)?.body).toMatchObject({ text: ':wave:', to: 'a1' })
  await ui.press({ key: 'mood:busy' })
  expect(posted.at(-1)).toMatchObject({ path: '/mood', body: { mood: 'busy' } })
  await ui.press({ key: 'dm:a1' })
  expect(await ui.find({ key: 'close' })).toBeDefined()

  // Typing is passed on, and closing puts the chat away until they write.
  await ui.input({ key: 'say-1', text: 'h', kind: 'change' })
  expect(posted.at(-1)).toMatchObject({ path: '/typing', body: { to: 'a1' } })
  await ui.press({ key: 'close' })
  expect(await ui.find({ key: 'room:a1' })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: /lobby talk/ })).toBeDefined()
  queue.push([said(3, 'still there? see https://example.com and `npm test`', { to: 'me', toName: 'grace' })])
  await clock.advance(100)
  expect(await ui.find({ key: 'room:a1' })).toBeDefined()
  await ui.press({ key: 'room:a1' })
  expect(await ui.find({ type: 'Text', text: /-- new --/ })).toBeDefined()
  await ui.unmount()
})

test('stickers and caption cards: SVG where the surface draws it, words elsewhere', async ($, on) => {
  const clock = mock.clock(on)
  mock.store(on, { name: 'grace' })
  const posted: Sent[] = []
  lobby(
    on,
    [said(1, ':rocket:'), said(2, ':meme: one does not simply | <b>ship</b> on friday'), said(3, ':nosuch:')],
    posted,
    [],
  )

  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await clock.advance(100)

  const desktop = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const drawn = await desktop.find({ type: 'Svg' })
  expect(drawn).toBeDefined()
  // An unknown name stays plain words.
  expect(await desktop.find({ type: 'Text', text: /:nosuch:/ })).toBeDefined()

  // The picker sends a sticker to the conversation on show.
  await desktop.press({ key: 'stickers' })
  await desktop.press({ key: 'sticker:party' })
  expect(posted.at(-1)).toMatchObject({ path: '/send', body: { text: ':party:' } })
  expect(await desktop.find({ key: 'sticker:party' })).toBeUndefined()
  await desktop.unmount()

  const terminal = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await terminal.find({ type: 'Text', text: /\[ship it\]/ })).toBeDefined()
  expect(await terminal.find({ type: 'Text', text: /one does not simply/ })).toBeDefined()
  await terminal.unmount()
})
