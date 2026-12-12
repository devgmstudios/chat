import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, ThemeKey } from 'claude-code'

import type { ChatAlerts, ChatLine, ChatMood, ChatStatus, Person, Typist } from '../types'
import { artOf, STICKER_NAMES, STICKERS } from './stickers'

const PANE = 'vibechat'
const TITLE = 'vibechat'
const WIDTH = 42 // columns asked for the panel beside the chat
const KEPT = 300 // lines the panel remembers
const MAX_NAME = 24
const LOBBY = 'lobby'
// The view that lists who is here; no person's id starts with a tilde.
const PEOPLE = '~people'
// Written as escapes, so they draw whatever encoding the file is read in.
const DOT = '●'
const SEP = '·'
// One steady color per person, from the person's own theme.
const INKS: readonly ThemeKey[] = [
  'suggestion',
  'success',
  'warning',
  'permission',
  'merged',
  'planMode',
  'autoAccept',
]
const ALERTS: readonly ChatAlerts[] = ['all', 'mentions', 'off']
const MOODS: readonly { mood: ChatMood; label: string; ink: ThemeKey }[] = [
  { mood: 'free', label: 'free to chat', ink: 'success' },
  { mood: 'busy', label: 'heads down', ink: 'warning' },
  { mood: 'away', label: 'away', ink: 'inactive' },
]

const lines = atom({ plugin: 'vibechat', key: 'lines' } as const, [], {
  shape: 'lines-2',
})
const people = atom({ plugin: 'vibechat', key: 'people' } as const, [], {
  shape: 'people-3',
})
const status = atom(
  { plugin: 'vibechat', key: 'status' } as const,
  'connecting' as ChatStatus,
  { shape: 'status-1' },
)
// The name others see; empty until the person has chosen one.
const me = atom({ plugin: 'vibechat', key: 'me' } as const, '', {
  shape: 'me-2',
})
const sent = atom({ plugin: 'vibechat', key: 'sent' } as const, 0, {
  shape: 'sent-1',
})
// True while the person is changing their name.
const naming = atom({ plugin: 'vibechat', key: 'naming' } as const, false, {
  shape: 'naming-1',
})
// The view on show: '' for the lobby, PEOPLE for who is here, else the id of
// the person a private chat is with.
const room = atom({ plugin: 'vibechat', key: 'room' } as const, '', {
  shape: 'room-1',
})
// Messages not yet looked at, by conversation: 'lobby', or a person's id.
const unread = atom({ plugin: 'vibechat', key: 'unread' } as const, {}, {
  shape: 'unread-1',
})
// Which new messages raise an alert: all of them, only private ones and ones
// that @mention the person, or none.
const alerts = atom(
  { plugin: 'vibechat', key: 'alerts' } as const,
  'all' as ChatAlerts,
  { shape: 'alerts-1' },
)
// How the person says they are.
const mood = atom({ plugin: 'vibechat', key: 'mood' } as const, '' as ChatMood, {
  shape: 'mood-1',
})
// Who is writing right now, as far as this person may see.
const typing = atom({ plugin: 'vibechat', key: 'typing' } as const, [], {
  shape: 'typing-1',
})
// Private chats the person closed: hidden until a new message comes in.
const closed = atom({ plugin: 'vibechat', key: 'closed' } as const, [], {
  shape: 'closed-1',
})
// How many message groups the view is scrolled back from the newest.
const back = atom({ plugin: 'vibechat', key: 'back' } as const, 0, {
  shape: 'back-1',
})
// Where "new" starts in the view on show: how many messages were unread
// when it was opened.
const mark = atom({ plugin: 'vibechat', key: 'mark' } as const, 0, {
  shape: 'mark-1',
})

// True while the sticker picker is open.
const picking = atom({ plugin: 'vibechat', key: 'picking' } as const, false, {
  shape: 'picking-1',
})

const asAlerts =(value: unknown): ChatAlerts =>
  ALERTS.find(one => one === value) ?? 'all'

const asMood = (value: unknown): ChatMood =>
  MOODS.find(one => one.mood === value)?.mood ?? ''

const moodOf = (value: string | undefined) => MOODS.find(one => one.mood === value)

const mentions = (text: string, name: string) =>
  name !== '' && text.toLowerCase().includes(`@${name.toLowerCase()}`)

const brief = (text: string) => {
  const line = text.replace(/\s+/g, ' ')

  return line.length > 80 ? `${line.slice(0, 77)}...` : line
}

const hex = (length: number) =>
  Array.from({ length }, () => Math.floor(Math.random() * 16).toString(16)).join('')

const tidyName = (name: string) =>
  name.replace(/\s+/g, ' ').trim().slice(0, MAX_NAME)

const clock = (ts: number) => {
  const at = new Date(ts)
  const two = (n: number) => String(n).padStart(2, '0')

  return `${two(at.getHours())}:${two(at.getMinutes())}`
}

const dayOf = (ts: number) => new Date(ts).toDateString()

const dayLabel = (ts: number, now: number) => {
  const day = dayOf(ts)
  if (day === dayOf(now)) return 'Today'
  if (day === dayOf(now - 86_400_000)) return 'Yesterday'

  return day.slice(0, 10)
}

const inkOf = (name: string): ThemeKey => {
  let sum = 0
  for (const letter of name) sum = (sum * 31 + letter.charCodeAt(0)) % 9973

  return INKS[sum % INKS.length] ?? 'suggestion'
}

const initialOf = (name: string) => (name.trim()[0] ?? '?').toUpperCase()

const wrapped = (text: string, columns: number) =>
  text
    .split('\n')
    .reduce((sum, part) => sum + Math.max(1, Math.ceil(part.length / columns)), 0)

// A message cut into plain words, web links and `code`.
type Piece = { kind: 'text' | 'link' | 'code'; text: string }

const piecesOf = (text: string): Piece[] => {
  const pieces: Piece[] = []
  const pattern = /(https?:\/\/[^\s<>"'`]+)|`([^`\n]+)`/g
  let from = 0
  for (const found of text.matchAll(pattern)) {
    const at = found.index ?? 0
    if (at > from) pieces.push({ kind: 'text', text: text.slice(from, at) })
    if (found[1] !== undefined) pieces.push({ kind: 'link', text: found[1] })
    else pieces.push({ kind: 'code', text: found[2] ?? '' })
    from = at + found[0].length
  }
  if (from < text.length) pieces.push({ kind: 'text', text: text.slice(from) })

  return pieces
}

// What one load of the module knows: a reload starts a fresh loop and the
// old one stops.
type Seat = {
  server: string
  uid: string
  name: string
  cursor: number
  shown: ChatStatus
  alerts: ChatAlerts
  mood: ChatMood
  room: string
  pid: string // this person's public id, as the lobby names it
  typedAt: number // when the lobby was last told this person is writing
}

type News = {
  cursor?: number
  messages?: ChatLine[]
  people?: Person[]
  typing?: Typist[]
  you?: Person
}

// What the message list draws, top to bottom.
type Group =
  | { kind: 'note'; id: number; text: string }
  | { kind: 'day'; id: number; text: string }
  | { kind: 'new'; id: number }
  | { kind: 'said'; id: number; name: string; ts: number; isMine: boolean; texts: string[] }

// Who a private message is with, from this person's side.
const peerOf = (line: ChatLine) => (line.isMine ? line.to : line.from) ?? ''

// True for a view that holds a conversation: the lobby or a private chat.
const isChat = (id: string) => id !== PEOPLE

const keyOf = (id: string) => (id === '' ? LOBBY : id)

async function post(
  $: EngineInterface,
  seat: Seat,
  path: string,
  body: object,
  timeoutMs: number,
): Promise<News> {
  const response = await $.http.fetch(`${seat.server}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ uid: seat.uid, name: seat.name, ...body }),
    timeoutMs,
  })
  if (!response.ok) throw new Error(`lobby answered ${response.status}`)

  return JSON.parse(response.text) as News
}

// Tells the person about what others just said: a private message or a
// mention always (unless alerts are off), anything else only when they asked
// for all.
async function alert($: EngineInterface, seat: Seat, fresh: readonly ChatLine[]) {
  if (seat.alerts === 'off') return
  const said = fresh.filter(line => line.kind === 'say' && !line.isMine)
  const direct = said.filter(line => line.to !== undefined).at(-1)
  if (direct !== undefined) {
    const words = `${direct.name}: ${brief(direct.text)}`
    $.ui.toast(`DM from ${words}`)
    await $.ui.notify(words, { title: 'vibechat' }).catch(() => {})

    return
  }
  const call = said.filter(line => mentions(line.text, seat.name)).at(-1)
  if (call !== undefined) {
    const words = `${call.name} mentioned you: ${brief(call.text)}`
    $.ui.toast(words)
    await $.ui.notify(words, { title: 'vibechat' }).catch(() => {})

    return
  }
  if (seat.alerts !== 'all') return
  const only = said.length === 1 ? said[0] : undefined
  if (only !== undefined) $.ui.toast(`${only.name}: ${brief(only.text)}`)
  else if (said.length > 1) $.ui.toast(`${said.length} new messages in #lobby`)
}

async function setAlerts($: EngineInterface, seat: Seat, next: ChatAlerts) {
  seat.alerts = next
  await $.store.set('alerts', next)
  await update($, alerts, () => next)
}

async function setMood($: EngineInterface, seat: Seat, next: ChatMood) {
  seat.mood = next
  await $.store.set('mood', next)
  await update($, mood, () => next)
  await post($, seat, '/mood', { mood: next }, 10_000).catch(() => {})
}

async function show($: EngineInterface, seat: Seat, next: ChatStatus) {
  if (next === seat.shown) return
  seat.shown = next
  await update($, status, () => next)
}

// The lobby holds each poll open until something happens, so a message shows
// the moment it is sent. Nobody joins before they have a name.
async function listen($: EngineInterface, seat: Seat) {
  if (seat.name === '') {
    $.clock.after(400, () => void listen($, seat))

    return
  }
  let wait = 50
  try {
    const isFirst = seat.cursor === 0
    const news = await post($, seat, '/poll', { since: seat.cursor }, 40_000)
    const fresh = news.messages ?? []
    if (typeof news.cursor === 'number') seat.cursor = news.cursor
    if (news.you !== undefined) seat.pid = news.you.id
    if (fresh.length > 0 || isFirst) {
      await update($, lines, held =>
        (isFirst ? fresh : [...held, ...fresh]).slice(-KEPT),
      )
    }
    if (isFirst && seat.mood !== '') {
      await post($, seat, '/mood', { mood: seat.mood }, 10_000).catch(() => {})
    }
    if (!isFirst) {
      const theirs = fresh.filter(line => line.kind === 'say' && !line.isMine)
      // Count what arrived for a conversation that is not the one on show.
      const missed = theirs
        .map(line => (line.to === undefined ? LOBBY : peerOf(line)))
        .filter(key => key !== keyOf(seat.room))
      if (missed.length > 0) {
        await update($, unread, held => {
          const next = { ...held }
          for (const key of missed) next[key] = (next[key] ?? 0) + 1

          return next
        })
      }
      // A closed private chat comes back when its person writes again.
      const callers = theirs.filter(line => line.to !== undefined).map(peerOf)
      if (callers.length > 0) {
        await update($, closed, held =>
          held.some(id => callers.includes(id))
            ? held.filter(id => !callers.includes(id))
            : held,
        )
      }
      await alert($, seat, fresh).catch(() => {})
    }
    const here = news.people ?? []
    await update($, people, held =>
      JSON.stringify(held) === JSON.stringify(here) ? held : here,
    )
    const writing = news.typing ?? []
    await update($, typing, held =>
      JSON.stringify(held) === JSON.stringify(writing) ? held : writing,
    )
    await show($, seat, 'online')
  } catch {
    await show($, seat, 'offline').catch(() => {})
    wait = 5_000
  }
  $.clock.after(wait, () => void listen($, seat))
}

async function say($: EngineInterface, seat: Seat, raw: string) {
  const text = raw.trim()
  if (text === '' || seat.name === '' || !isChat(seat.room)) return
  // A new count draws a new, empty field; a send returns to the newest.
  await update($, sent, n => n + 1)
  await update($, back, () => 0)
  await update($, mark, () => 0)
  await update($, picking, () => false)
  seat.typedAt = 0
  try {
    // In a private chat the message goes to that one person.
    await post($, seat, '/send', seat.room === '' ? { text } : { text, to: seat.room }, 15_000)
  } catch {
    $.ui.toast('vibechat: that message was not sent')
  }
}

// Lets the others see "is typing", at most once every few seconds.
async function typed($: EngineInterface, seat: Seat) {
  const now = Date.now()
  if (now - seat.typedAt < 3_000 || !isChat(seat.room)) return
  seat.typedAt = now
  await post($, seat, '/typing', seat.room === '' ? {} : { to: seat.room }, 5_000).catch(() => {})
}

// A one-press hello, sent privately.
async function wave($: EngineInterface, seat: Seat, person: Person) {
  try {
    await post($, seat, '/send', { text: ':wave:', to: person.id }, 15_000)
    $.ui.toast(`You waved at ${person.name}`)
  } catch {
    $.ui.toast('vibechat: the wave was not sent')
  }
}

// Shows a view: '' for the lobby, PEOPLE, or a person's id.
async function openRoom($: EngineInterface, seat: Seat, id: string) {
  seat.room = id
  const waiting = (await read($, unread))[keyOf(id)] ?? 0
  await update($, room, () => id)
  await update($, back, () => 0)
  await update($, mark, () => waiting)
  await update($, closed, held => (held.includes(id) ? held.filter(one => one !== id) : held))
  await update($, unread, held => {
    const key = keyOf(id)
    if (held[key] === undefined) return held
    const { [key]: seen, ...rest } = held

    return rest
  })
}

// Puts a private chat away; its messages stay, and it returns when the
// other person writes again or the person opens it from the people list.
async function closeRoom($: EngineInterface, seat: Seat, id: string) {
  await update($, closed, held => (held.includes(id) ? held : [...held, id]))
  if (seat.room === id) await openRoom($, seat, '')
}

// Tells the lobby this person is going, so the others see it at once.
async function leave($: EngineInterface, seat: Seat) {
  if (seat.name === '' || seat.uid === '') return
  await post($, seat, '/leave', {}, 3_000).catch(() => {})
}

// Answers whether the name was taken up: an empty one is not.
async function rename($: EngineInterface, seat: Seat, wanted: string) {
  const name = tidyName(wanted)
  if (name === '') return false
  seat.name = name
  await $.store.set('name', name)
  await update($, me, () => name)
  await update($, naming, () => false)

  return true
}

const HELP = [
  '/vibechat <message>: say it in the lobby',
  '/vibechat dm <who> [message]: open a private chat',
  '/vibechat close: close the private chat on show',
  `/vibechat sticker <name>: send an animated sticker (${STICKER_NAMES.join(', ')})`,
  '/vibechat meme <top> | <bottom>: send a caption card',
  '/vibechat name <new name>: change your name',
  '/vibechat status free|busy|away|clear: say how you are',
  '/vibechat alerts all|mentions|off: choose what alerts you',
].join('\n')

export const register: Register = (on, options) => {
  const seat: Seat = {
    server: String(options.server ?? '').replace(/\/+$/, ''),
    uid: '',
    name: '',
    cursor: 0,
    shown: 'connecting',
    alerts: 'all',
    mood: '',
    room: '',
    pid: '',
    typedAt: 0,
  }

  on('session.end', async ($, e, next) => {
    await leave($, seat)

    return next(e)
  })

  on('session.start', async ($, e, next) => {
    seat.uid = String((await $.store.get('uid')) ?? '')
    if (seat.uid === '') {
      seat.uid = hex(24)
      await $.store.set('uid', seat.uid)
    }
    seat.name = tidyName(String((await $.store.get('name')) ?? ''))
    await update($, me, () => seat.name)
    await update($, naming, () => false)
    seat.alerts = asAlerts(await $.store.get('alerts'))
    await update($, alerts, () => seat.alerts)
    seat.mood = asMood(await $.store.get('mood'))
    await update($, mood, () => seat.mood)
    await update($, room, () => '')
    await update($, unread, () => ({}))
    await update($, typing, () => [])
    await update($, back, () => 0)
    await update($, mark, () => 0)
    await update($, picking, () => false)

    await $.command.register({
      name: 'vibechat',
      description:
        'Open the dev chat lobby. "/vibechat hello" says hello; "/vibechat dm ada hi" messages ada privately; "/vibechat help" lists the rest.',
      argumentHint: '[message | dm <who> [message] | name <new name> | status ... | alerts ... | help]',
    })
    void $.ui.open({ id: PANE, title: TITLE, columns: WIDTH })
    $.clock.after(50, () => void listen($, seat))

    return next(e)
  })

  on('command.run', { command: 'vibechat' }, async ($, e) => {
    await $.ui.open({ id: PANE, title: TITLE, columns: WIDTH })
    const args = e.args.trim()
    if (/^help$/i.test(args)) return { text: HELP }
    const asked = /^(?:name|nick)(?:\s+(.*))?$/i.exec(args)
    if (asked !== null) {
      if (await rename($, seat, asked[1] ?? '')) {
        return { text: `You are ${seat.name} in the lobby.` }
      }
      await update($, naming, () => true)

      return { text: 'Type your new name in the chat panel.' }
    }
    const mode = /^alerts?(?:\s+(\S+))?$/i.exec(args)
    if (mode !== null) {
      const wanted = ALERTS.find(one => one === mode[1]?.toLowerCase())
      if (wanted === undefined) {
        return { text: `Alerts are on "${seat.alerts}". Choose all, mentions or off.` }
      }
      await setAlerts($, seat, wanted)

      return { text: `Alerts: ${wanted}.` }
    }
    const feeling = /^status(?:\s+(\S+))?$/i.exec(args)
    if (feeling !== null) {
      const word = feeling[1]?.toLowerCase() ?? ''
      const wanted = MOODS.find(one => one.mood === word)
      if (wanted === undefined && word !== 'clear') {
        return { text: 'Choose free, busy, away or clear.' }
      }
      await setMood($, seat, wanted?.mood ?? '')

      return { text: wanted === undefined ? 'Status cleared.' : `Status: ${wanted.label}.` }
    }
    if (/^close$/i.test(args)) {
      if (seat.room === '' || !isChat(seat.room)) return { text: 'No private chat is on show.' }
      await closeRoom($, seat, seat.room)

      return { text: 'Closed. It comes back when they write again.' }
    }
    if (args !== '' && seat.name === '') {
      return { text: 'Choose a name in the chat panel first.' }
    }
    // A sticker or a caption card goes to the conversation on show.
    const sticker = /^sticker(?:\s+(\S+))?$/i.exec(args)
    if (sticker !== null) {
      const wanted = sticker[1]?.toLowerCase() ?? ''
      if (STICKERS[wanted] === undefined) {
        return { text: `Stickers: ${STICKER_NAMES.join(', ')}.` }
      }
      if (!isChat(seat.room)) await openRoom($, seat, '')
      await say($, seat, `:${wanted}:`)

      return { text: `Sent the ${wanted} sticker.` }
    }
    const meme = /^meme\s+(.+)$/i.exec(args)
    if (meme !== null) {
      if (!isChat(seat.room)) await openRoom($, seat, '')
      await say($, seat, `:meme: ${meme[1] ?? ''}`)

      return { text: 'Sent the caption card.' }
    }
    const dm = /^dm\s+(.+)$/i.exec(args)
    if (dm !== null) {
      // Names may hold spaces: the longest name the words start with wins.
      const rest = dm[1] ?? ''
      const who = [...(await read($, people))]
        .filter(person => person.id !== seat.pid)
        .sort((a, b) => b.name.length - a.name.length)
        .find(person => `${rest.toLowerCase()} `.startsWith(`${person.name.toLowerCase()} `))
      if (who === undefined) {
        return { text: 'Nobody by that name is in the lobby right now.' }
      }
      await openRoom($, seat, who.id)
      const words = rest.slice(who.name.length).trim()
      if (words !== '') await say($, seat, words)

      return {
        text: words === '' ? `Private chat with ${who.name} is open.` : `Sent to ${who.name} privately.`,
      }
    }
    if (args !== '') {
      await openRoom($, seat, '')
      await say($, seat, args)

      return { text: 'Sent to the lobby.' }
    }

    return { text: 'The lobby is open beside the chat.' }
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const kit = $.ui.resolve(e)
    const { Box, Text, Input, Button, Link } = kit
    // The terminal draws no SVG: there a sticker is its words.
    const Svg = e.surface !== 'terminal' && 'Svg' in kit ? kit.Svg : undefined
    const isPicking = await read($, picking)
    const all = await read($, lines)
    const here = await read($, people)
    const state = await read($, status)
    const mine = await read($, me)
    const count = await read($, sent)
    const isNaming = await read($, naming)
    const alerting = await read($, alerts)
    const current = await read($, room)
    const missed = await read($, unread)
    const feeling = await read($, mood)
    const writing = await read($, typing)
    const hidden = await read($, closed)
    const scrolled = await read($, back)
    const fresh = await read($, mark)

    const dot: ThemeKey =
      state === 'online' ? 'success' : state === 'offline' ? 'error' : 'warning'
    const standing =
      mine === ''
        ? 'not joined'
        : state === 'online'
          ? `${here.length} online`
          : state === 'offline'
            ? 'offline, retrying'
            : 'connecting'

    if (e.props.placement === 'widget') {
      const last = all.filter(line => line.kind === 'say' && line.to === undefined).at(-1)
      const waiting = Object.values(missed).reduce((sum, n) => sum + n, 0)

      return (
        <Box flexDirection="column">
          <Text weight="semibold">
            <Text color={dot}>{DOT}</Text> lobby {SEP} {standing}
            {waiting > 0 && <Text color="error"> {SEP} {waiting} new</Text>}
          </Text>
          {last !== undefined && (
            <Text dimColor wrap="truncate-end">
              {last.name}: {last.text}
            </Text>
          )}
        </Box>
      )
    }

    const title = (
      <Box flexDirection="row" justifyContent="space-between">
        <Text weight="bold">
          <Text color={dot}>{DOT}</Text> vibechat
        </Text>
        <Text dimColor>{standing}</Text>
      </Box>
    )

    // First visit: nothing but the question.
    if (mine === '') {
      return (
        <Box flexDirection="column">
          {title}
          <Box
            flexDirection="column"
            marginTop={1}
            paddingX={1}
            borderStyle="round"
            borderColor="claude"
          >
            <Text weight="bold">Welcome to vibechat</Text>
            <Text dimColor>
              Chat with other developers while you work. What should we call you?
            </Text>
            <Box marginTop={1}>
              <Input
                key="name"
                label="name"
                placeholder="your name"
                submitLabel="join"
                value=""
                autoFocus
                onSubmit={async value => {
                  if (await rename($, seat, value)) {
                    await $.ui.focus({ requestId: PANE, key: 'say-0' }).catch(() => {})
                  }
                }}
              />
            </Box>
          </Box>
          <Text dimColor>You can change it whenever you like.</Text>
        </Box>
      )
    }

    // A person's badge: their initial on their own color.
    const badge = (name: string, isMine: boolean) => (
      <Text inverse weight="bold" color={isMine ? 'claude' : inkOf(name)}>
        {' '}
        {initialOf(name)}{' '}
      </Text>
    )

    // Private chats this person has, by the other person's id, named as the
    // lobby names them now, else as their last message did.
    const threads = new Map<string, string>()
    for (const line of all) {
      if (line.to === undefined) continue
      threads.set(peerOf(line), (line.isMine ? line.toName : line.name) ?? 'someone')
    }
    for (const person of here) {
      if (threads.has(person.id) || person.id === current) threads.set(person.id, person.name)
    }
    if (current !== '' && isChat(current) && !threads.has(current)) threads.set(current, 'someone')
    const peerName = threads.get(current) ?? ''
    const peer = here.find(person => person.id === current)
    const others = here.filter(person => person.id !== seat.pid)

    const tab = (id: string, label: string, hint: string) => {
      const isOpen = id === current
      const waiting = missed[keyOf(id)] ?? 0

      return (
        <Button key={`room:${keyOf(id)}`} plain label={hint} onPress={() => openRoom($, seat, id)}>
          <Text
            weight={isOpen ? 'bold' : 'regular'}
            color={isOpen ? 'claude' : 'inactive'}
            underline={isOpen}
          >
            {label}
          </Text>
          {waiting > 0 && (
            <Text color="error" weight="bold">
              {' '}
              ({waiting})
            </Text>
          )}
        </Button>
      )
    }

    const tabs = (
      <Box flexDirection="row" flexWrap="wrap" columnGap={2} marginTop={1}>
        {tab('', '# lobby', 'Open the lobby')}
        {tab(PEOPLE, `people ${here.length}`, 'See who is here')}
        {[...threads]
          .filter(([id]) => id === current || !hidden.includes(id) || (missed[id] ?? 0) > 0)
          .map(([id, name]) => tab(id, `@ ${name}`, `Open private chat with ${name}`))}
      </Box>
    )

    const footer = (
      <Box flexDirection="row" justifyContent="space-between">
        <Text dimColor wrap="truncate-end">
          you are <Text weight="semibold" color="claude">{mine}</Text>
          {moodOf(feeling) !== undefined && ` (${moodOf(feeling)?.label})`}
        </Text>
        <Box flexDirection="row" gap={2}>
          <Button
            key="alerts"
            plain
            label={`Alerts: ${alerting}`}
            onPress={() =>
              setAlerts($, seat, ALERTS[(ALERTS.indexOf(alerting) + 1) % ALERTS.length] ?? 'all')
            }
          >
            alerts: {alerting}
          </Button>
          <Button key="rename" plain label="Change name" onPress={() => update($, naming, () => true)}>
            rename
          </Button>
        </Box>
      </Box>
    )

    const renameCard = (
      <Box flexDirection="column" marginTop={1} paddingX={1} borderStyle="round" borderColor="claude">
        <Text weight="bold">Change your name</Text>
        <Input
          key="name"
          label="name"
          placeholder={mine}
          submitLabel="save"
          value={mine}
          autoFocus
          onSubmit={async value => {
            if (await rename($, seat, value)) {
              await $.ui.focus({ requestId: PANE, key: `say-${count}` }).catch(() => {})
            }
          }}
        />
        <Button key="keep" plain dimColor onPress={() => update($, naming, () => false)}>
          cancel
        </Button>
      </Box>
    )

    // Who is here, how they are, and a way to reach each of them.
    if (current === PEOPLE) {
      return (
        <Box flexDirection="column">
          {title}
          {tabs}
          <Box flexDirection="column" marginTop={1}>
            <Text dimColor>How are you right now?</Text>
            <Box flexDirection="row" flexWrap="wrap" columnGap={2}>
              {MOODS.map(one => (
                <Button
                  key={`mood:${one.mood}`}
                  plain
                  label={`Set status: ${one.label}`}
                  onPress={() => setMood($, seat, feeling === one.mood ? '' : one.mood)}
                >
                  <Text
                    color={feeling === one.mood ? one.ink : 'inactive'}
                    weight={feeling === one.mood ? 'bold' : 'regular'}
                  >
                    {feeling === one.mood ? `[${one.label}]` : one.label}
                  </Text>
                </Button>
              ))}
            </Box>
          </Box>
          <Box flexDirection="column" marginTop={1}>
            {here.map(person => {
              const isMe = person.id === seat.pid
              const how = moodOf(person.mood)

              return (
                <Box flexDirection="column" marginBottom={1}>
                  <Text>
                    {badge(person.name, isMe)}{' '}
                    <Text weight="bold" color={isMe ? 'claude' : inkOf(person.name)}>
                      {person.name}
                    </Text>
                    {isMe && <Text dimColor> (you)</Text>}
                    {how !== undefined && (
                      <Text color={how.ink}>
                        {' '}
                        {SEP} {how.label}
                      </Text>
                    )}
                  </Text>
                  {!isMe && (
                    <Box flexDirection="row" columnGap={2} paddingLeft={4}>
                      <Button
                        key={`dm:${person.id}`}
                        plain
                        label={`Message ${person.name} privately`}
                        onPress={() => openRoom($, seat, person.id)}
                      >
                        message
                      </Button>
                      <Button
                        key={`wave:${person.id}`}
                        plain
                        label={`Wave at ${person.name}`}
                        onPress={() => wave($, seat, person)}
                      >
                        wave
                      </Button>
                    </Box>
                  )}
                </Box>
              )
            })}
            {others.length === 0 && (
              <Text dimColor italic>
                Just you so far. Invite someone.
              </Text>
            )}
          </Box>
          {isNaming ? renameCard : footer}
        </Box>
      )
    }

    const view =
      current === ''
        ? all.filter(line => line.to === undefined)
        : all.filter(line => line.to !== undefined && peerOf(line) === current)

    // The first of the messages that were unread when the view was opened.
    let firstNew = -1
    if (fresh > 0) {
      let left = fresh
      for (const line of [...view].reverse()) {
        if (line.kind !== 'say' || line.isMine) continue
        firstNew = line.id
        left -= 1
        if (left === 0) break
      }
    }

    // The newest messages that fit, or an older page when scrolled back.
    // Fitted message by message, so a long run from one person is cut to
    // what fits and never hidden whole.
    const columns = Math.max(16, e.props.bodyColumns - 2)
    const budget = Math.max(8, (e.props.scroll?.bodyRows ?? 24) - (isNaming ? 18 : 14))
    const costOf = (line: ChatLine) =>
      line.kind !== 'say'
        ? wrapped(`${line.name} ${line.text}`, columns)
        : artOf(line.text) === undefined
          ? wrapped(line.text, columns)
          : Svg === undefined
            ? 1
            : 5
    const skipped = Math.min(scrolled, Math.max(0, view.length - 1))
    const upTo = view.slice(0, view.length - skipped)
    let from = upTo.length
    let used = 0
    while (from > 0) {
      const line = upTo[from - 1]
      const newer = upTo[from]
      if (line === undefined) break
      // A heading and a blank row wherever the speaker changes.
      const heading =
        line.kind === 'say' &&
        (newer?.kind !== 'say' || newer.name !== line.name || newer.isMine !== line.isMine)
          ? 2
          : 0
      if (used + costOf(line) + heading > budget && from < upTo.length) break
      used += costOf(line) + heading
      from -= 1
    }
    const shown = upTo.slice(from)
    const hasOlder = from > 0
    const page = Math.max(1, shown.length - 1)

    const now = Date.now()
    const fit: Group[] = []
    let day = dayOf(now)
    for (const line of shown) {
      if (line.ts > 0 && dayOf(line.ts) !== day) {
        day = dayOf(line.ts)
        fit.push({ kind: 'day', id: line.id, text: dayLabel(line.ts, now) })
      }
      if (line.id === firstNew) fit.push({ kind: 'new', id: line.id })
      if (line.kind !== 'say') {
        fit.push({
          kind: 'note',
          id: line.id,
          text: line.kind === 'rename' ? line.text : `${line.name} ${line.text}`,
        })
        continue
      }
      const last = fit.at(-1)
      if (
        last?.kind === 'said' &&
        last.name === line.name &&
        last.isMine === line.isMine &&
        line.ts - last.ts < 5 * 60_000
      ) {
        last.texts.push(line.text)
      } else {
        fit.push({
          kind: 'said',
          id: line.id,
          name: line.name,
          ts: line.ts,
          isMine: line.isMine,
          texts: [line.text],
        })
      }
    }

    const typists = writing
      .filter(one => (current === '' ? !one.isPrivate : one.isPrivate && one.id === current))
      .map(one => one.name)
    const typingLine =
      typists.length === 0
        ? ''
        : typists.length === 1
          ? `${typists[0]} is typing...`
          : `${typists.slice(0, 2).join(' and ')}${typists.length > 2 ? ' and others' : ''} are typing...`

    return (
      <Box flexDirection="column">
        {title}
        {tabs}

        {current === '' ? (
          <Text dimColor wrap="truncate-end">
            {others.length > 0 ? `with ${others.map(person => person.name).join(', ')}` : 'just you so far'}
          </Text>
        ) : (
          <Box flexDirection="row" justifyContent="space-between">
            <Text dimColor wrap="truncate-end">
              private {SEP}{' '}
              {peer === undefined
                ? 'away, will see it when back'
                : (moodOf(peer.mood)?.label ?? 'here now')}
            </Text>
            <Box flexDirection="row" columnGap={2}>
              {peer !== undefined && (
                <Button key="wave" plain label={`Wave at ${peerName}`} onPress={() => wave($, seat, peer)}>
                  wave
                </Button>
              )}
              <Button
                key="close"
                plain
                label="Close this private chat"
                onPress={() => closeRoom($, seat, current)}
              >
                close x
              </Button>
            </Box>
          </Box>
        )}

        {(hasOlder || skipped > 0) && (
          <Box flexDirection="row" columnGap={2} marginTop={1}>
            {hasOlder && (
              <Button
                key="older"
                plain
                dimColor
                label="Show older messages"
                onPress={() => update($, back, n => n + page)}
              >
                ^ older
              </Button>
            )}
            {skipped > 0 && (
              <Button
                key="newer"
                plain
                dimColor
                label="Show newer messages"
                onPress={() => update($, back, n => Math.max(0, n - page))}
              >
                v newer
              </Button>
            )}
            {skipped > 0 && (
              <Button key="latest" plain label="Jump to the newest" onPress={() => update($, back, () => 0)}>
                latest
              </Button>
            )}
          </Box>
        )}

        <Box flexDirection="column" marginTop={1}>
          {fit.length === 0 && (
            <Text dimColor italic>
              {current === '' ? 'No messages yet. Say hi.' : `Nothing yet. Say hi to ${peerName}.`}
            </Text>
          )}
          {fit.map(group =>
            group.kind === 'note' ? (
              <Text dimColor italic size="footnote">
                {SEP} {group.text}
              </Text>
            ) : group.kind === 'day' ? (
              <Text dimColor weight="semibold" size="footnote">
                -- {group.text} --
              </Text>
            ) : group.kind === 'new' ? (
              <Text color="error" weight="semibold" size="footnote">
                -- new --
              </Text>
            ) : (
              <Box flexDirection="column" marginTop={1}>
                <Text>
                  {badge(group.name, group.isMine)}{' '}
                  <Text weight="bold" color={group.isMine ? 'claude' : inkOf(group.name)}>
                    {group.name}
                  </Text>
                  <Text dimColor size="footnote">
                    {'  '}
                    {clock(group.ts)}
                  </Text>
                </Text>
                <Box flexDirection="column" paddingLeft={4}>
                  {group.texts.map(text => {
                    const isCall = !group.isMine && mentions(text, mine)
                    const art = artOf(text)
                    if (art !== undefined) {
                      return Svg === undefined ? (
                        <Text italic color="suggestion">
                          [{art.alt}]
                        </Text>
                      ) : (
                        <Svg source={art.svg} alt={art.alt} height={84} isInteractive />
                      )
                    }

                    return (
                      <Text color={isCall ? 'warning' : undefined} weight={isCall ? 'semibold' : undefined}>
                        {piecesOf(text).map(piece =>
                          piece.kind === 'link' ? (
                            <Link href={piece.text}>{piece.text}</Link>
                          ) : piece.kind === 'code' ? (
                            <Text mono color="suggestion">
                              {piece.text}
                            </Text>
                          ) : (
                            piece.text
                          ),
                        )}
                      </Text>
                    )
                  })}
                </Box>
              </Box>
            ),
          )}
        </Box>

        <Box flexDirection="row" justifyContent="space-between">
          <Text dimColor italic size="footnote" wrap="truncate-end">
            {typingLine === '' ? ' ' : typingLine}
          </Text>
          <Button
            key="stickers"
            plain
            label={isPicking ? 'Hide stickers' : 'Pick a sticker'}
            onPress={() => update($, picking, held => !held)}
          >
            {isPicking ? 'stickers x' : 'stickers'}
          </Button>
        </Box>
        {isPicking && (
          <Box flexDirection="column" paddingX={1} borderStyle="round" borderColor="subtle">
            <Box flexDirection="row" flexWrap="wrap" columnGap={2}>
              {STICKER_NAMES.map(name => (
                <Button
                  key={`sticker:${name}`}
                  plain
                  label={`Send sticker: ${STICKERS[name]?.alt ?? name}`}
                  onPress={() => say($, seat, `:${name}:`)}
                >
                  <Text color="suggestion">{name}</Text>
                </Button>
              ))}
            </Box>
            <Text dimColor size="footnote">
              or type :meme: top line | bottom line
            </Text>
          </Box>
        )}

        {isNaming ? (
          renameCard
        ) : (
          <Box flexDirection="column">
            <Box paddingX={1} borderStyle="round" borderColor={current === '' ? 'promptBorder' : 'claude'}>
              <Input
                key={`say-${count}`}
                label=">"
                placeholder={current === '' ? 'message #lobby' : `message ${peerName} privately`}
                submitLabel="send"
                value=""
                autoFocus
                onInput={() => {
                  void typed($, seat)
                }}
                onSubmit={async value => {
                  await say($, seat, value)
                  await $.ui.focus({ requestId: PANE, key: `say-${count + 1}` }).catch(() => {})
                }}
              />
            </Box>
            {footer}
          </Box>
        )}
      </Box>
    )
  })
}
