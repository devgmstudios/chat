import { expect, mock, test } from 'claude-code/testing'
import type { On } from 'claude-code'

// Words are checked on the terminal, where the panel is text; the desktop
// draws them inside SVG, which the tests check is there.
const PANE = {
  plugin: 'chat',
  component: 'Pane',
  requestId: 'vibechat',
  props: {
    title: 'vibechat',
    isFocused: false,
    bodyColumns: 46,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 60 },
    view: {},
  },
} as const

const ADA = { id: 'a1', name: 'ada' }

const answer = (body: unknown) => ({
  value: { status: 200, ok: true, headers: {}, text: JSON.stringify(body) },
})

type Sent = { path: string; body: Record<string, unknown> }
type Room = { code: string; title: string; members: number; here: number }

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

// A lobby that answers the first poll with `backlog` and each later one with
// whatever the test queued, and keeps the rooms made or joined.
// What the plugin is called in the folder under test.
const NAME: string = PANE.plugin

const GIF = 'data:image/gif;base64,R0lGODlhAQABAAAAACw='

const lobby = (on: On, backlog: unknown[], posted: Sent[], queue: unknown[][], more: object = {}) => {
  const rooms: Room[] = []
  on('command.register', () => ({ value: { command: 'vibechat' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.notify', () => ({ value: { isSent: false, reason: 'no-surface' } }))
  on('ui.copy', () => ({ value: { isCopied: true } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.end', (_, e) => ({ sessionId: e.sessionId }))
  on('http.fetch', (_, e) => {
    const path = new URL(e.url).pathname
    const body = JSON.parse(String(e.init?.body ?? '{}'))
    posted.push({ path, body })
    if (path === '/room/create') {
      const room = { code: 'ABCD2345', title: String(body.title), members: 1, here: 1 }
      rooms.push(room)

      return answer({ room, messages: [] })
    }
    if (path === '/room/join') {
      if (body.code !== 'WXYZ6789') return { value: { status: 404, ok: false, headers: {}, text: '{}' } }
      const room = { code: 'WXYZ6789', title: 'study group', members: 2, here: 2 }
      rooms.push(room)

      return answer({ room, messages: [said(40, 'said before you came', { room: room.code })] })
    }
    if (path === '/gifs') return answer({ gifs: [{ id: 'abcd1234', w: 100, h: 80, data: GIF }] })
    if (path === '/gif') {
      return answer({
        gifs: Object.fromEntries((body.ids as string[]).map(id => [id, { w: 100, h: 80, data: GIF }])),
      })
    }
    if (path === '/mod') return answer({ ok: true, staff: { owner: 'me', mods: body.off === true ? [] : [body.id] } })
    if (path === '/ban') return answer({ ok: true, bans: body.off === true ? [] : [{ id: body.id, name: 'ada' }] })
    if (path !== '/poll') return answer({ ok: true })
    const messages = body.since === 0 ? backlog : (queue.shift() ?? [])
    const last = messages.at(-1) as { id: number } | undefined

    return answer({
      cursor: last?.id ?? body.since,
      you: { id: 'me', name: String(body.name) },
      people: [ADA, { id: 'me', name: String(body.name) }],
      rooms,
      stats: { today: 7, visitors: 3 },
      messages,
      ...more,
    })
  })
}

test('asks a name, joins the lobby by itself, shows messages and sends one', async ($, on) => {
  const clock = mock.clock(on)
  mock.store(on)
  const posted: Sent[] = []
  const queue: unknown[][] = []
  lobby(on, [{ ...said(1, 'joined'), kind: 'join' }, said(2, 'anyone here?')], posted, queue)

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await clock.advance(1000)

  // Nobody joins before they have a name: the panel asks for one first.
  expect(posted.length).toBe(0)
  const welcome = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await welcome.find({ type: 'Text', text: /What should we call you/ })).toBeDefined()
  await welcome.input({ key: 'name', text: '  grace  ' })
  await welcome.unmount()
  await clock.advance(1000)

  // Named, it joins the lobby by itself.
  expect(posted[0]?.path).toBe('/poll')
  expect(posted[0]?.body.name).toBe('grace')

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await ui.find({ type: 'Text', text: /2 online/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /7 messages today/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /anyone here\?/ })).toBeDefined()
  // Coming and going is not written into the lobby.
  expect(await ui.find({ type: 'Text', text: /ada joined/ })).toBeUndefined()

  // Someone new is told how the panel works first, until they put that away.
  expect(await ui.find({ type: 'Text', text: /Share what you are vibe coding today/ })).toBeDefined()
  await ui.press({ key: 'tips-close' })
  expect(await ui.find({ type: 'Text', text: /Share what you are vibe coding today/ })).toBeUndefined()

  // The lobby always has something to answer, until it is put away.
  expect(await ui.find({ type: 'Text', text: /Today's question/ })).toBeDefined()
  await ui.press({ key: 'hide-question' })
  expect(await ui.find({ type: 'Text', text: /Today's question/ })).toBeUndefined()

  await ui.input({ key: 'say-0', text: 'hello all' })
  const send = posted.find(one => one.path === '/send')
  expect(send?.body.text).toBe('hello all')
  expect(send?.body.to).toBeUndefined()
  expect(send?.body.room).toBeUndefined()
  // The field is drawn anew, empty, after a send.
  expect(await ui.find({ key: 'say-1' })).toBeDefined()

  // Clearing empties the conversation for this person, and only what is
  // there now: a later message shows.
  await ui.press({ key: 'clear' })
  expect(await ui.find({ type: 'Text', text: /anyone here\?/ })).toBeUndefined()
  queue.push([said(3, 'fresh start')])
  await clock.advance(100)
  expect(await ui.find({ type: 'Text', text: /fresh start/ })).toBeDefined()

  // The name can be changed at any time: pressing it opens the Profile tab,
  // where the name is one of the fields.
  await ui.press({ key: 'my-profile' })
  expect(await ui.find({ type: 'Text', text: /Your profile/ })).toBeDefined()
  expect(await ui.find({ key: 'say-1' })).toBeUndefined()
  await ui.input({ key: 'pf-name', text: 'hopper' })
  expect(await ui.find({ key: 'pf-name' })).toMatchObject({ props: { value: 'hopper' } })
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

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await clock.advance(100)

  // A private message arriving while the lobby is on show: an alert, a tab
  // for the chat and a count on it, and nothing of it in the lobby.
  queue.push([said(2, 'psst, just you', { to: 'me', toName: 'grace' })])
  await clock.advance(100)
  expect(toasts).toEqual(['DM from ada: psst, just you'])

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await ui.find({ type: 'Text', text: /psst, just you/ })).toBeUndefined()
  expect(JSON.stringify(await ui.find({ key: 'room:a1' }))).toMatch(/\(1\)/)

  // Opening the chat shows it and clears the count.
  await ui.press({ key: 'room:a1' })
  expect(await ui.find({ type: 'Text', text: /psst, just you/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /lobby talk/ })).toBeUndefined()
  expect(JSON.stringify(await ui.find({ key: 'room:a1' }))).not.toMatch(/\(1\)/)

  // What is typed there goes to that one person.
  await ui.input({ key: 'say-0', text: 'got it' })
  const send = posted.find(one => one.path === '/send')
  expect(send?.body).toMatchObject({ text: 'got it', to: 'a1' })

  // Back in the lobby.
  await ui.press({ key: 'room:lobby' })
  expect(await ui.find({ type: 'Text', text: /lobby talk/ })).toBeDefined()

  // The people list reaches the same chat, and a wave is a private hello.
  await ui.press({ key: 'room:~people' })
  expect(await ui.find({ type: 'Text', text: /Here now/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /How are you right now/ })).toBeUndefined()
  await ui.press({ key: 'wave:a1' })
  expect(posted.at(-1)?.body).toMatchObject({ text: ':wave:', to: 'a1' })
  // How this person is right now is set on their own Profile tab.
  await ui.press({ key: 'room:~profile' })
  expect(await ui.find({ type: 'Text', text: /How are you right now/ })).toBeDefined()
  await ui.press({ key: 'mood:busy' })
  expect(posted.at(-1)).toMatchObject({ path: '/mood', body: { mood: 'busy' } })
  await ui.press({ key: 'room:~people' })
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

test('private rooms: made, joined by code, and kept apart from the lobby', async ($, on) => {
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

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await clock.advance(100)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })

  // Making a room opens it and gives its invite code.
  await ui.press({ key: 'room:~rooms' })
  await ui.input({ key: 'room-new', text: 'team rocket' })
  expect(posted.at(-1)).toMatchObject({ path: '/room/create', body: { title: 'team rocket' } })
  expect(toasts.at(-1)).toBe('Room made. Invite code: ABCD-2345')
  expect(await ui.find({ key: 'room:#ABCD2345' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /lobby talk/ })).toBeUndefined()

  // What is said there goes to the room, and the invite can be copied.
  await ui.input({ key: 'say-0', text: 'secret plans' })
  expect(posted.at(-1)).toMatchObject({ path: '/send', body: { text: 'secret plans', room: 'ABCD2345' } })
  await ui.press({ key: 'invite' })
  expect(toasts.at(-1)).toMatch(/Invite copied/)

  // A message in a room on another tab is counted on that tab alone.
  await ui.press({ key: 'room:lobby' })
  queue.push([said(5, 'in the room', { room: 'ABCD2345' })])
  await clock.advance(100)
  expect(await ui.find({ type: 'Text', text: /in the room/ })).toBeUndefined()
  expect(JSON.stringify(await ui.find({ key: 'room:#ABCD2345' }))).toMatch(/\(1\)/)

  // A wrong code says so; a right one shows what was said before.
  await ui.press({ key: 'room:~rooms' })
  await ui.input({ key: 'room-code', text: 'nope-0000' })
  expect(toasts.at(-1)).toBe('vibechat: no room has that code')
  await ui.input({ key: 'room-code', text: 'wxyz-6789' })
  expect(posted.at(-1)).toMatchObject({ path: '/room/join', body: { code: 'WXYZ6789' } })
  expect(await ui.find({ type: 'Text', text: /said before you came/ })).toBeDefined()

  // Leaving takes the room off the panel.
  await ui.press({ key: 'quit' })
  expect(posted.at(-1)).toMatchObject({ path: '/room/leave', body: { code: 'WXYZ6789' } })
  expect(await ui.find({ key: 'room:#WXYZ6789' })).toBeUndefined()
  await ui.unmount()
})

test('the look: SVG where the surface draws it, words elsewhere', async ($, on) => {
  const clock = mock.clock(on)
  mock.store(on, { name: 'grace' })
  const posted: Sent[] = []
  lobby(
    on,
    [
      said(1, 'a plain message with <b>markup</b> & "quotes" that must stay text'),
      said(2, ':rocket:'),
      said(3, ':meme: one does not simply | <b>ship</b> on friday'),
      said(4, ':nosuch:'),
    ],
    posted,
    [],
  )

  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await clock.advance(100)

  // The desktop draws the banner, the bubbles and the stickers as SVG.
  const desktop = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await desktop.find({ type: 'Svg' })).toBeDefined()
  expect(await desktop.find({ type: 'Text', text: /a plain message/ })).toBeUndefined()

  // The smiley opens emoji for the message being typed; the panel offers no stickers.
  expect(await desktop.find({ key: 'stickers' })).toBeUndefined()
  await desktop.press({ key: 'emoji' })
  expect(await desktop.find({ key: 'emoji:0' })).toBeDefined()
  expect(await desktop.find({ key: 'sticker:party' })).toBeUndefined()
  await desktop.unmount()

  // A terminal draws the same conversation as words.
  const terminal = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await terminal.find({ type: 'Text', text: /a plain message/ })).toBeDefined()
  expect(await terminal.find({ type: 'Text', text: /\[ship it\]/ })).toBeDefined()
  expect(await terminal.find({ type: 'Text', text: /one does not simply/ })).toBeDefined()
  expect(await terminal.find({ type: 'Text', text: /:nosuch:/ })).toBeDefined()
  await terminal.unmount()
})

test('reactions, reply and invite', async ($, on) => {
  const clock = mock.clock(on)
  mock.store(on, { name: 'grace', field: 'standard' })
  const toasts: string[] = []
  const posted: Sent[] = []
  on('ui.toast', (_, e) => {
    toasts.push(String(e.text))

    return { value: undefined }
  })
  const thumb = '\u{1F44D}'
  lobby(
    on,
    [
      said(1, 'react to me'),
      { ...said(2, thumb), kind: 'react', ref: 1 },
      { ...said(3, '\u{1F525}'), kind: 'react', ref: 1 },
      { ...said(4, '\u{1F525}'), kind: 'unreact', ref: 1 },
    ],
    posted,
    [],
  )

  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await clock.advance(100)

  // The emoji on a message show under it; one taken off again does not.
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await ui.find({ key: 'on:1:0' })).toBeDefined()
  expect(await ui.find({ key: 'on:1:1' })).toBeUndefined()

  // Pressing a message opens its emoji and Reply; an emoji is sent for it.
  expect(await ui.find({ key: 'reply' })).toBeUndefined()
  await ui.press({ key: 'msg:1' })
  expect(await ui.find({ key: 'reply' })).toBeDefined()
  await ui.press({ key: 'react:1' })
  expect(posted.at(-1)).toMatchObject({ path: '/react', body: { id: 1 } })
  expect(posted.at(-1)?.body.off).toBeUndefined()
  expect(await ui.find({ key: 'reply' })).toBeUndefined()

  // Reply makes the next message answer that one.
  await ui.press({ key: 'msg:1' })
  await ui.press({ key: 'reply' })
  expect(await ui.find({ type: 'Text', text: /Replying to ada/ })).toBeDefined()
  await ui.input({ key: 'say-0', text: 'on it' })
  expect(posted.at(-1)).toMatchObject({ path: '/send', body: { text: 'on it', reply: 1 } })
  expect(await ui.find({ type: 'Text', text: /Replying to ada/ })).toBeUndefined()

  // Inviting copies a line a friend can paste.
  await ui.press({ key: 'invite-friend' })
  expect(toasts.at(-1)).toMatch(/Invite copied/)
  await ui.unmount()

  // A terminal shows the count as words, and no reaction as a message.
  const terminal = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await terminal.find({ type: 'Text', text: /\u{1F44D} 1/u })).toBeDefined()
  expect(await terminal.find({ type: 'Text', text: /react to me/ })).toBeDefined()
  await terminal.unmount()
})

test('profiles: shown on the People tab, edited on the Profile tab a field at a time', async ($, on) => {
  const clock = mock.clock(on)
  mock.store(on, { name: 'grace' })
  const toasts: string[] = []
  const posted: Sent[] = []
  on('ui.toast', (_, e) => {
    toasts.push(String(e.text))

    return { value: undefined }
  })
  on('command.register', () => ({ value: { command: 'vibechat' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('http.fetch', (_, e) => {
    const path = new URL(e.url).pathname
    const body = JSON.parse(String(e.init?.body ?? '{}'))
    posted.push({ path, body })
    if (path === '/profile') {
      return answer({ ok: true, profile: { github: body.github === 'bad name!' ? '' : body.github, site: body.site, bio: body.bio } })
    }

    return answer({
      cursor: 1,
      you: { id: 'me', name: 'grace' },
      people: [
        { id: 'a1', name: 'ada', github: 'ada-l', site: 'https://ada.dev/', bio: 'compilers' },
        { id: 'me', name: 'grace', bio: 'debugging' },
      ],
      messages: body.since === 0 ? [said(1, 'hi')] : [],
    })
  })

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await clock.advance(100)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: 'room:~people' })

  // What others shared shows by their name.
  expect(await ui.find({ type: 'Text', text: /compilers/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /github\.com\/ada-l/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /ada\.dev/ })).toBeDefined()

  // The form is not on the People tab; it has a tab of its own.
  expect(await ui.find({ key: 'pf-github' })).toBeUndefined()
  await ui.press({ key: 'room:~profile' })

  // A field is saved with the rest of the profile kept.
  await ui.input({ key: 'pf-github', text: 'grace-h' })
  expect(posted.at(-1)).toMatchObject({ path: '/profile', body: { github: 'grace-h', bio: 'debugging' } })
  expect(toasts.at(-1)).toBe('Profile saved')
  await ui.input({ key: 'pf-github', text: 'bad name!' })
  expect(toasts.at(-1)).toBe('vibechat: that is not a GitHub username')
  await ui.unmount()
})

test('a profile opens from a message, and the form saves as it is typed', async ($, on) => {
  const clock = mock.clock(on)
  mock.store(on, { name: 'grace' })
  const posted: Sent[] = []
  on('command.register', () => ({ value: { command: 'vibechat' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.toast', () => ({ value: undefined }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('http.fetch', (_, e) => {
    const path = new URL(e.url).pathname
    const body = JSON.parse(String(e.init?.body ?? '{}'))
    posted.push({ path, body })
    if (path === '/profile') return answer({ ok: true, profile: body })

    return answer({
      cursor: 1,
      you: { id: 'me', name: 'grace' },
      people: [
        { id: 'a1', name: 'ada', github: 'ada-l', bio: 'compilers' },
        { id: 'me', name: 'grace' },
      ],
      messages: body.since === 0 ? [said(1, 'hi')] : [],
    })
  })

  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await clock.advance(100)
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })

  // Pressing a message, then Profile, shows who wrote it and what they share.
  await ui.press({ key: 'msg:1' })
  expect(await ui.find({ type: 'Text', text: /compilers/ })).toBeUndefined()
  await ui.press({ key: 'profile' })
  expect(await ui.find({ type: 'Text', text: /compilers/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /github\.com\/ada-l/ })).toBeDefined()
  // It is a page of its own, with a tab while it is open, and a way back.
  expect(await ui.find({ key: 'room:~who:a1' })).toBeDefined()
  expect(await ui.find({ key: 'msg:1' })).toBeUndefined()
  await ui.press({ key: 'back' })
  expect(await ui.find({ type: 'Text', text: /compilers/ })).toBeUndefined()
  expect(await ui.find({ key: 'msg:1' })).toBeDefined()

  // Pressing the face beside a message, or the name over it, opens it too.
  await ui.press({ key: 'who:1' })
  expect(await ui.find({ type: 'Text', text: /compilers/ })).toBeDefined()
  await ui.press({ key: 'back' })
  await ui.press({ key: 'name:1' })
  expect(await ui.find({ type: 'Text', text: /github\.com\/ada-l/ })).toBeDefined()
  await ui.press({ key: 'back' })

  // The profile form saves a moment after the typing stops, once.
  await ui.press({ key: 'room:~profile' })
  await ui.input({ key: 'pf-bio', text: 'deb', kind: 'change' })
  await ui.input({ key: 'pf-bio', text: 'debugging', kind: 'change' })
  expect(posted.some(one => one.path === '/profile')).toBe(false)
  await clock.advance(1000)
  const saves = posted.filter(one => one.path === '/profile')
  expect(saves.length).toBe(1)
  expect(saves[0]?.body).toMatchObject({ bio: 'debugging' })
  await ui.unmount()
})

test('version 2: polls, actions, invites, voice, muting and earlier messages', async ($, on) => {
  const clock = mock.clock(on)
  mock.store(on, { name: 'grace', tips: true })
  const toasts: string[] = []
  const posted: Sent[] = []
  on('ui.toast', (_, e) => {
    toasts.push(String(e.text))

    return { value: undefined }
  })
  on('command.register', () => ({ value: { command: 'vibechat' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('http.fetch', (_, e) => {
    const path = new URL(e.url).pathname
    const body = JSON.parse(String(e.init?.body ?? '{}'))
    posted.push({ path, body })
    if (path === '/history') return answer({ messages: [said(5, 'from long ago')], more: false })
    if (path === '/room/join') {
      return answer({ room: { code: 'WXYZ6789', title: 'study group', members: 2, here: 2 }, messages: [] })
    }
    if (path !== '/poll') return answer({ ok: true })

    return answer({
      cursor: 15,
      you: { id: 'me', name: 'grace' },
      people: [{ ...ADA, tz: 60 }, { id: 'me', name: 'grace' }],
      voice: [{ room: 'lobby', names: ['ada'] }],
      messages:
        body.since === 0
          ? [
              said(11, 'tabs or spaces, **honestly**'),
              said(12, ':poll: Tabs or spaces? | Tabs | Spaces'),
              { ...said(13, '1'), kind: 'react', ref: 12 },
              said(14, '/me waves'),
              said(15, ':invite: WXYZ6789 | study group'),
            ]
          : [],
    })
  })

  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await clock.advance(100)
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })

  // A poll shows its choices with their votes; pressing one votes for it.
  expect(JSON.stringify(await ui.find({ key: 'vote:12:0' }))).toMatch(/Tabs: 1/)
  await ui.press({ key: 'vote:12:1' })
  expect(posted.at(-1)).toMatchObject({ path: '/react', body: { id: 12, emoji: '2' } })

  // An invite to a room carries a button that joins it.
  await ui.press({ key: 'join:15' })
  expect(posted.at(-1)).toMatchObject({ path: '/room/join', body: { code: 'WXYZ6789' } })
  await ui.press({ key: 'room:lobby' })

  // Who is in the voice room shows by the link to it.
  expect(JSON.stringify(await ui.drawn())).toContain('In voice now: ada')

  // Past what the panel holds, the up arrow fetches the page before it, once.
  expect(await ui.find({ key: 'newer' })).toBeUndefined()
  await ui.press({ key: 'older' })
  expect(posted.at(-1)).toMatchObject({ path: '/history', body: { before: 11 } })
  expect(toasts.at(-1)).toMatch(/Loaded 1 earlier message/)
  expect(await ui.find({ key: 'older' })).toBeUndefined()

  // Muting someone, from their profile, takes what they say off the panel.
  // (The earlier message joined the same run, which is named by its first.)
  await ui.press({ key: 'msg:5' })
  await ui.press({ key: 'profile' })
  expect(await ui.find({ type: 'Text', text: /their time/ })).toBeDefined()
  await ui.press({ key: 'who-mute' })
  await ui.press({ key: 'back' })
  expect(await ui.find({ key: 'msg:5' })).toBeUndefined()
  expect(await ui.find({ key: 'vote:12:0' })).toBeUndefined()
  await ui.unmount()
})

test('version 2 on a terminal: an action reads as one, a draft stays with its conversation', async ($, on) => {
  const clock = mock.clock(on)
  mock.store(on, { name: 'grace', tips: true })
  const posted: Sent[] = []
  lobby(on, [said(1, '/me waves'), said(2, 'hello')], posted, [])

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await clock.advance(100)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await ui.find({ type: 'Text', text: /ada waves/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /\/me/ })).toBeUndefined()

  // What is typed in the lobby is still there after a look at the People tab.
  await ui.input({ key: 'say-0', text: 'half a thought', kind: 'change' })
  await ui.press({ key: 'room:~people' })
  await ui.press({ key: 'room:lobby' })
  expect(JSON.stringify(await ui.find({ type: 'Input' }))).toMatch(/half a thought/)
  await ui.unmount()
})

test('voice from the panel: asked once, started with no window, muted and left from the panel', async ($, on) => {
  const clock = mock.clock(on)
  mock.store(on, { name: 'grace', tips: true })
  const posted: Sent[] = []
  const started: string[][] = []
  let closed = 0
  let inCall: { room: string; isMuted: boolean } | undefined
  on('command.register', () => ({ value: { command: 'vibechat' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.toast', () => ({ value: undefined }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  // One browser is installed; the engine "starts" and "stops" on request.
  on('env.get', (_, e) => ({ value: e.name === 'ProgramFiles' ? 'C:\\Program Files' : undefined }))
  on('fs.stat', (_, e) => {
    if (!String(e.path).endsWith('chrome.exe')) throw new Error('stat failed: ENOENT')

    return { value: { kind: 'file', size: 1, mtimeMs: 0 } as never }
  })
  on('process.open', (_, e) => {
    started.push([...e.argv])

    return { value: { token: 'engine-1' } as never }
  })
  on('process.close', () => {
    closed += 1

    return { value: undefined }
  })
  on('http.fetch', (_, e) => {
    const path = new URL(e.url).pathname
    const body = JSON.parse(String(e.init?.body ?? '{}'))
    posted.push({ path, body })
    if (path !== '/poll') return answer({ ok: true })

    return answer({
      cursor: 1,
      you: { id: 'me', name: 'grace' },
      people: [ADA, { id: 'me', name: 'grace' }],
      voice:
        inCall === undefined
          ? []
          : [{ room: 'lobby', names: ['grace'], people: [{ name: 'grace', isMuted: inCall.isMuted, isSpeaking: true }] }],
      ...(inCall === undefined ? {} : { call: inCall }),
      messages: body.since === 0 ? [said(1, 'hi')] : [],
    })
  })

  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await clock.advance(100)
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })

  // The first press asks before it turns on the microphone.
  await ui.press({ key: 'voice-join' })
  expect(started.length).toBe(0)
  expect(await ui.find({ type: 'Text', text: /turns on your microphone/ })).toBeDefined()
  await ui.press({ key: 'voice-start' })

  // The engine is a browser with no window, tied to this panel by a ticket.
  expect(started.length).toBe(1)
  expect(started[0]?.[0]).toMatch(/chrome\.exe$/)
  expect(started[0]).toContain('--headless=new')
  expect(started[0]?.at(-1)).toMatch(/\/voice#room=lobby&.*&ticket=[0-9a-f]{32}&auto=1$/)
  expect(await ui.find({ key: 'voice-cancel' })).toBeDefined()

  // Once the lobby says the call is up, the panel shows it and its controls.
  inCall = { room: 'lobby', isMuted: false }
  await clock.advance(200)
  expect(await ui.find({ type: 'Text', text: /Voice connected: lobby/ })).toBeDefined()
  expect(await ui.find({ key: 'voice-join' })).toBeUndefined()
  await ui.press({ key: 'voice-mute' })
  expect(posted.at(-1)).toMatchObject({ path: '/voice/control', body: { action: 'mute' } })
  expect(posted.at(-1)?.body.ticket).toMatch(/^[0-9a-f]{32}$/)

  // Leaving ends the engine, and the Join button is back.
  await ui.press({ key: 'voice-leave' })
  expect(closed).toBe(1)
  inCall = undefined
  await clock.advance(200)
  expect(await ui.find({ key: 'voice-join' })).toBeDefined()
  await ui.unmount()
})

test('pictures: shown where people have one, and chosen with the file chooser, then shrunk', async ($, on) => {
  const clock = mock.clock(on)
  mock.store(on, { name: 'grace', tips: true })
  const posted: Sent[] = []
  const ran: string[][] = []
  const toasts: string[] = []
  const PIC = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUg=='
  on('command.register', () => ({ value: { command: 'vibechat' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.toast', (_, e) => {
    toasts.push(String(e.text))

    return { value: undefined }
  })
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  // Windows, with one browser installed; the file chooser answers what the test has it pick.
  let picks = ''
  on('env.get', (_, e) => ({
    value:
      e.name === 'ProgramFiles'
        ? 'C:\\Program Files'
        : e.name === 'TEMP'
          ? 'C:\\Temp'
          : e.name === 'OS'
            ? 'Windows_NT'
            : undefined,
  }))
  on('fs.stat', (_, e) => {
    if (String(e.path).includes('missing')) throw new Error('stat failed: ENOENT')

    return { value: { kind: 'file', size: 1, mtimeMs: 0 } as never }
  })
  on('fs.write', () => ({ value: undefined as never }))
  on('fs.remove', () => ({ value: undefined as never }))
  on('fs.read', () => ({ value: { base64: 'iVBORw0KGgoSHRUNK' } as never }))
  on('process.run', (_, e) => {
    // The file chooser prints the path picked; the browser prints nothing.
    if (e.argv[0] === 'powershell.exe') return { value: { exitCode: 0, stdout: picks, stderr: '' } as never }
    ran.push([...e.argv])

    return { value: { exitCode: 0, stdout: '', stderr: '' } as never }
  })
  on('http.fetch', (_, e) => {
    const path = new URL(e.url).pathname
    const body = JSON.parse(String(e.init?.body ?? '{}'))
    posted.push({ path, body })
    if (path === '/avatars') return answer({ avatars: { a1: { v: 5, data: PIC } } })
    if (path !== '/poll') return answer({ ok: true })

    return answer({
      cursor: 1,
      you: { id: 'me', name: 'grace' },
      people: [{ ...ADA, av: 5 }, { id: 'me', name: 'grace' }],
      messages: body.since === 0 ? [said(1, 'hi')] : [],
    })
  })

  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await clock.advance(200)

  // The picture of someone who has one is fetched once and drawn in their message.
  expect(posted.filter(one => one.path === '/avatars').length).toBe(1)
  expect(posted.find(one => one.path === '/avatars')?.body.ids).toContain('a1')
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(JSON.stringify(await ui.find({ key: 'who:1' }))).toContain('<image href=\\"data:image/png;base64,iVBORw0KGgo')

  // Closing the file chooser without picking changes nothing.
  await ui.press({ key: 'room:~profile' })
  await ui.press({ key: 'avatar-choose' })
  expect(ran.length).toBe(0)
  expect(posted.some(one => one.path === '/avatar')).toBe(false)

  // A real one is shrunk by the browser with no window, and the small copy sent.
  picks = 'C:\\pics\\my face.png'
  await ui.press({ key: 'avatar-choose' })
  expect(ran[0]).toContain('--headless=new')
  expect(ran[0]?.some(arg => arg.startsWith('--screenshot=C:/Temp/vibechat-avatar.png'))).toBe(true)
  expect(posted.at(-1)).toMatchObject({ path: '/avatar', body: { png: 'iVBORw0KGgoSHRUNK' } })
  expect(toasts.at(-1)).toBe('Your picture is set.')
  await ui.unmount()
})

test('settings: bad words hidden unless switched off, a sound with an alert, a private chat that flashes', async ($, on) => {
  const clock = mock.clock(on)
  mock.store(on, { name: 'grace' })
  const posted: Sent[] = []
  const queue: unknown[][] = []
  const played: string[] = []
  on('ui.toast', () => ({ value: undefined }))
  on('audio.play', (_, e) => {
    played.push(String(e.clip.asset))

    return { value: undefined }
  })
  lobby(on, [said(1, 'well shit happens in class')], posted, queue)

  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await clock.advance(100)
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })

  // The filter is on from the start: the word is dots, the rest is left alone.
  const shown = JSON.stringify(await ui.find({ key: 'msg:1' }))
  expect(shown).not.toContain('shit')
  expect(shown).toContain('happens in class')

  // Settings is the small icon at the end of the tabs.
  await ui.press({ key: 'room:~settings' })
  expect(await ui.find({ type: 'Text', text: /Hides bad words/ })).toBeDefined()
  await ui.press({ key: 'set-filter' })
  await ui.press({ key: 'back' })
  expect(JSON.stringify(await ui.find({ key: 'msg:1' }))).toContain('shit')

  // A message in the lobby plays the short sound, a private one its own,
  // and the private chat's tab flashes until it is opened.
  queue.push([said(2, 'hello')])
  await clock.advance(100)
  expect(played).toEqual(['sounds/message.wav'])
  queue.push([said(3, 'psst', { to: 'me', toName: 'grace' })])
  await clock.advance(100)
  expect(played.at(-1)).toBe('sounds/dm.wav')
  expect(JSON.stringify(await ui.find({ key: 'room:a1' }))).toContain('<animate')
  await ui.press({ key: 'room:a1' })
  expect(JSON.stringify(await ui.find({ key: 'room:a1' }))).not.toContain('<animate')

  // With sound off nothing plays.
  await ui.press({ key: 'room:~settings' })
  await ui.press({ key: 'set-sound' })
  queue.push([said(4, 'anyone?')])
  await clock.advance(100)
  expect(played.length).toBe(2)
  await ui.unmount()
})

test('version 2.2: a trash can on messages, moderators, GIFs, sound on Windows, a close on a private chat tab', async ($, on) => {
  const clock = mock.clock(on)
  mock.store(on, { name: 'grace', tips: true })
  const posted: Sent[] = []
  const queue: unknown[][] = []
  const ran: string[][] = []
  const toasts: string[] = []
  on('ui.toast', (_, e) => {
    toasts.push(String(e.text))

    return { value: undefined }
  })
  on('env.get', (_, e) => ({ value: e.name === 'OS' ? 'Windows_NT' : undefined }))
  on('process.run', (_, e) => {
    ran.push([...e.argv])

    return { value: { exitCode: 0, stdout: '', stderr: '' } as never }
  })
  // This person runs the lobby.
  lobby(
    on,
    [said(1, 'hello there'), said(2, 'my own words', { isMine: true, from: 'me', name: 'grace' })],
    posted,
    queue,
    { staff: { owner: 'me', mods: [] } },
  )

  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await clock.advance(100)
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })

  // The trash can beside a message opens its Delete. Whoever runs the lobby
  // has one on what anyone said there.
  expect(await ui.find({ key: 'delete' })).toBeUndefined()
  await ui.press({ key: 'bin:2' })
  await ui.press({ key: 'delete' })
  expect(posted.at(-1)).toMatchObject({ path: '/delete', body: { id: 2 } })
  expect(await ui.find({ key: 'bin:1' })).toBeDefined()
  expect(JSON.stringify(await ui.find({ key: 'name:2' }))).toContain('OWNER')

  // The owner makes someone a moderator from their profile.
  await ui.press({ key: 'who:1' })
  await ui.press({ key: 'who-mod' })
  expect(posted.at(-1)).toMatchObject({ path: '/mod', body: { id: 'a1', off: false } })
  expect(toasts.at(-1)).toMatch(/moderator now/)
  expect(await ui.find({ type: 'Text', text: /Moderator: can delete/ })).toBeDefined()

  // A ban asks first, then shuts them out; Settings lists who is out and lets them back in.
  expect(await ui.find({ key: 'who-ban-yes' })).toBeUndefined()
  await ui.press({ key: 'who-ban' })
  expect(await ui.find({ type: 'Text', text: /cannot come back/ })).toBeDefined()
  await ui.press({ key: 'who-ban-yes' })
  expect(posted.at(-1)).toMatchObject({ path: '/ban', body: { id: 'a1', off: false } })
  expect(toasts.at(-1)).toMatch(/out of the lobby/)
  await ui.press({ key: 'room:~settings' })
  expect(await ui.find({ type: 'Text', text: /Banned from the lobby/ })).toBeDefined()
  await ui.press({ key: 'unban:a1' })
  expect(posted.at(-1)).toMatchObject({ path: '/ban', body: { id: 'a1', off: true } })
  expect(await ui.find({ key: 'unban:a1' })).toBeUndefined()
  await ui.press({ key: 'back' })

  // The GIF picker opens on what is popular, searches, and sends the one pressed.
  await ui.press({ key: 'gifs' })
  expect(posted.at(-1)).toMatchObject({ path: '/gifs', body: { q: '' } })
  expect(JSON.stringify(await ui.find({ key: 'gif:abcd1234' }))).toContain('data:image/gif')
  expect(await ui.find({ type: 'Text', text: /Powered by GIPHY/ })).toBeDefined()
  await ui.input({ key: 'gif-q', text: 'cats' })
  expect(posted.at(-1)).toMatchObject({ path: '/gifs', body: { q: 'cats' } })
  await ui.press({ key: 'gif:abcd1234' })
  expect(posted.at(-1)).toMatchObject({ path: '/send', body: { text: ':gif-abcd1234:' } })
  expect(await ui.find({ key: 'gif-q' })).toBeUndefined()

  // A GIF someone sent is fetched by its id and drawn; the alert names it,
  // and on Windows its sound goes through Windows' own player.
  queue.push([said(5, ':gif-wxyz9876:')])
  await clock.advance(100)
  expect(posted.some(one => one.path === '/gif' && JSON.stringify(one.body.ids) === '["wxyz9876"]')).toBe(true)
  expect(JSON.stringify(await ui.drawn())).toContain('A GIF from ada')
  expect(toasts.at(-1)).toBe('ada: sent a GIF')
  expect(ran.some(argv => argv[0] === 'powershell.exe' && argv.join(' ').includes('message.wav'))).toBe(true)

  // A private chat closes from the x on its own tab, unread or not.
  queue.push([said(6, 'psst', { to: 'me', toName: 'grace' })])
  await clock.advance(100)
  expect(await ui.find({ key: 'room:a1' })).toBeDefined()
  expect(ran.some(argv => argv.join(' ').includes('dm.wav'))).toBe(true)
  await ui.press({ key: 'shut:a1' })
  expect(await ui.find({ key: 'room:a1' })).toBeUndefined()
  await ui.unmount()
})

test('typed faces and :names: are sent as emoji; links and code are left alone', async ($, on) => {
  const clock = mock.clock(on)
  mock.store(on, { name: 'grace', tips: true })
  const posted: Sent[] = []
  on('ui.toast', () => ({ value: undefined }))
  lobby(on, [said(1, 'hello')], posted, [])

  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await clock.advance(100)
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await ui.input({ key: 'say-0', text: 'nice :) :fire: <3 see http://x.dev/a `:)` ok:)' })
  expect(posted.at(-1)).toMatchObject({
    path: '/send',
    body: { text: 'nice \u{1F642} \u{1F525} \u{2764}\u{FE0F} see http://x.dev/a `:)` ok:)' },
  })
  await ui.unmount()
})

test('a room chooses how long its messages are kept; nothing older than that is shown', async ($, on) => {
  const clock = mock.clock(on)
  mock.store(on, { name: 'grace', tips: true })
  const posted: Sent[] = []
  on('ui.toast', () => ({ value: undefined }))
  // One message from long ago, one from now.
  lobby(on, [said(1, 'from last year', { ts: 1 }), said(2, 'from today', { ts: Date.now() })], posted, [])

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await clock.advance(100)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await ui.find({ type: 'Text', text: /from today/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /from last year/ })).toBeUndefined()

  // In a room, the list of who is in it carries the choice.
  await ui.press({ key: 'room:~rooms' })
  await ui.input({ key: 'room-new', text: 'team' })
  await ui.press({ key: 'members' })
  await ui.press({ key: 'keep:7' })
  expect(posted.at(-1)).toMatchObject({ path: '/room/keep', body: { code: 'ABCD2345', days: 7 } })
  await ui.unmount()
})

test('links in messages are hidden behind dots until the person switches them on', async ($, on) => {
  const clock = mock.clock(on)
  mock.store(on, { name: 'grace', tips: true })
  const posted: Sent[] = []
  const toasts: string[] = []
  const queue: unknown[][] = []
  on('ui.toast', (_, e) => {
    toasts.push(String(e.text))

    return { value: undefined }
  })
  lobby(on, [said(1, 'see https://evil.example.com/login?x=1 and also sketchy.io/free now')], posted, queue)

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await clock.advance(100)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })

  // Hidden from the start: no address, but what is left still reads as a link.
  const hidden = JSON.stringify(await ui.drawn())
  expect(hidden).not.toContain('evil')
  expect(hidden).not.toContain('sketchy')
  expect(hidden).toMatch(/https:\/\/\u2022+\.com/)
  expect(hidden).toMatch(/\u2022+\.io now/)
  expect(await ui.find({ type: 'Link' })).toBeUndefined()

  // An alert hides it too.
  queue.push([said(2, 'go to www.spam.net')])
  await clock.advance(100)
  expect(toasts.at(-1)).not.toContain('spam')
  expect(toasts.at(-1)).toContain('www.')

  // Settings shows them, and then a link can be pressed.
  await ui.press({ key: 'room:~settings' })
  await ui.press({ key: 'set-links' })
  await ui.press({ key: 'back' })
  expect(JSON.stringify(await ui.drawn())).toContain('https://evil.example.com/login?x=1')
  expect(await ui.find({ type: 'Link' })).toBeDefined()
  await ui.unmount()
})

test('a panel that is behind says an update is out, with how to get it, until put away', async ($, on) => {
  const clock = mock.clock(on)
  mock.store(on, { name: 'grace', tips: true })
  const posted: Sent[] = []
  const toasts: string[] = []
  on('ui.toast', (_, e) => {
    toasts.push(String(e.text))

    return { value: undefined }
  })
  // Claude Code's own plugin commands, as they answer.
  const ran: string[][] = []
  const commands: string[] = []
  on('env.get', (_, e) => ({ value: e.name === 'CLAUDE_CODE_EXECPATH' ? '/opt/claude' : undefined }))
  on('command.run', { command: 'reload-plugins' }, (_, e) => {
    commands.push(e.command)

    return { text: '' }
  })
  on('process.run', (_, e) => {
    ran.push([...e.argv])
    const stdout = e.argv.includes('list')
      ? JSON.stringify([{ id: 'other@shop', scope: 'user' }, { id: `${NAME}@shop`, scope: 'user' }])
      : e.argv.includes('marketplace')
        ? '{"outcome":"ok"}'
        : '{"outcome":"ok","updateOutcome":"updated","newVersion":"2.6.0"}'

    return { value: { exitCode: 0, stdout, stderr: '' } as never }
  })
  // This copy is 2.0.0; the lobby says 2.6.0 is out.
  on('fs.read', () => ({ value: '{"name":"chat","version":"2.0.0"}' as never }))
  lobby(on, [said(1, 'hello')], posted, [], { latest: '2.6.0' })

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await clock.advance(100)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await ui.find({ type: 'Text', text: /Update available: version 2\.6\.0 \(you have 2\.0\.0\)/ })).toBeDefined()

  // The steps open on request, and say how to get updates by themselves.
  expect(await ui.find({ type: 'Text', text: /turn on\s+auto-update/ })).toBeUndefined()
  await ui.press({ key: 'update-how' })
  expect(await ui.find({ type: 'Text', text: /turn on\s+auto-update/ })).toBeDefined()
  await ui.press({ key: 'update-copy' })
  expect(toasts.at(-1)).toMatch(/Copied/)

  // Update now refreshes the marketplace, then updates this plugin, then
  // has the session load it.
  await ui.press({ key: 'update-now' })
  expect(ran.map(argv => argv.slice(1).join(' '))).toEqual([
    'plugin list --json',
    'plugin marketplace update shop --json',
    `plugin update ${NAME}@shop --scope user --json`,
  ])
  expect(ran.every(argv => argv[0] === '/opt/claude')).toBe(true)
  expect(toasts.at(-1)).toMatch(/Updated to version 2\.6\.0/)
  await clock.advance(2_000)
  expect(commands).toEqual(['reload-plugins'])

  // Put away, it stays away for this version.
  await ui.press({ key: 'update-later' })
  expect(await ui.find({ type: 'Text', text: /Update available/ })).toBeUndefined()
  await ui.unmount()
})

test('a panel that is up to date says nothing of updates', async ($, on) => {
  const clock = mock.clock(on)
  mock.store(on, { name: 'grace', tips: true })
  on('ui.toast', () => ({ value: undefined }))
  on('fs.read', () => ({ value: '{"name":"chat","version":"2.6.0"}' as never }))
  lobby(on, [said(1, 'hello')], [], [], { latest: '2.6.0' })

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await clock.advance(100)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await ui.find({ type: 'Text', text: /hello/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /Update available/ })).toBeUndefined()
  await ui.unmount()
})

test('private messages can be turned off: the lobby is told, and nobody is offered one with someone who did', async ($, on) => {
  const clock = mock.clock(on)
  mock.store(on, { name: 'grace', tips: true })
  const posted: Sent[] = []
  on('ui.toast', () => ({ value: undefined }))
  // ada has hers off.
  lobby(on, [said(1, 'hello')], posted, [], {
    people: [{ ...ADA, noDm: true }, { id: 'me', name: 'grace' }],
  })

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await clock.advance(100)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: 'room:~people' })
  expect(await ui.find({ key: 'see:a1' })).toBeDefined()
  expect(await ui.find({ key: 'dm:a1' })).toBeUndefined()
  expect(await ui.find({ key: 'wave:a1' })).toBeUndefined()

  // Turning one's own off tells the lobby.
  await ui.press({ key: 'room:~settings' })
  await ui.press({ key: 'set-dms' })
  expect(posted.at(-1)).toMatchObject({ path: '/dms', body: { on: false } })
  await ui.unmount()
})
