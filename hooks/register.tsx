import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, ThemeKey, UiPressArgument } from 'claude-code'

import type {
  ChatAlerts,
  ChatLine,
  ChatMood,
  ChatPrefs,
  ChatStatus,
  LobbyStats,
  Person,
  RoomInfo,
  Staff,
  Typist,
  VoiceRoom,
} from '../types'
import {
  banner,
  card,
  chip,
  divider,
  FACE_WIDE,
  flat,
  flatFace,
  flatHead,
  flatLines,
  flatTool,
  gifArt,
  initialOf,
  linkCard,
  nameplate,
  portrait,
  setShade,
  typingDots,
  voiceRow,
} from './skin'
import type { ChipLook, Shade } from './skin'
import { artOf, STICKER_NAMES, STICKERS } from './stickers'

const PANE = 'vibechat'
const TITLE = 'vibechat'
const WIDTH = 46 // columns asked for the panel beside the chat
const KEPT = 2000 // lines the panel remembers
const MAX_NAME = 24
const LOBBY = 'lobby'
// Views that hold no conversation; no person's id starts with a tilde.
const PEOPLE = '~people'
const ROOMS = '~rooms'
const PROFILE = '~profile'
const SETTINGS = '~settings'
// Someone else's profile: this, then their public id.
const WHO = '~who:'
// A button's height as the panel draws one, in pixels.
const CHIP_TALL = 34
// A cell of the surface's code font, in pixels, near enough to size SVG by.
const CELL_WIDE = 7.6
const CELL_TALL = 20
const INSTALL = '/plugin install chat --marketplace devgmstudios/claude-chat-plugin'
const INVITE = `Come chat while you code: a chat panel that lives inside Claude Code. In a Claude Code terminal run: ${INSTALL} and then type /chat`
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
// One a day, the same for everyone, so the lobby always has something to
// answer.
const QUESTIONS = [
  'What are you building today?',
  'What is the bug that ate your morning?',
  'What did Claude get surprisingly right for you this week?',
  'What is one prompt trick you wish you had known sooner?',
  'What are you stuck on right now? Someone here may know.',
  'What did you ship most recently?',
  'What tool or library are you glad you found this month?',
  'What would you build if you had a free weekend?',
  'What is the weirdest thing in your codebase?',
  'What are you learning at the moment?',
  'What was your last "it works!" moment?',
  'What is your stack, and would you pick it again?',
  'What do you wish Claude Code did that it does not?',
  'What is a small win from today?',
]

const lines = atom({ plugin: 'chat', key: 'lines' } as const, [], {
  shape: 'lines-3',
})
const people = atom({ plugin: 'chat', key: 'people' } as const, [], {
  shape: 'people-3',
})
const status = atom(
  { plugin: 'chat', key: 'status' } as const,
  'connecting' as ChatStatus,
  { shape: 'status-1' },
)
// The name others see; empty until the person has chosen one.
const me = atom({ plugin: 'chat', key: 'me' } as const, '', {
  shape: 'me-2',
})
const sent = atom({ plugin: 'chat', key: 'sent' } as const, 0, {
  shape: 'sent-1',
})
// The view on show: '' for the lobby, PEOPLE, ROOMS, PROFILE, '#' and a code for a
// private room, else the id of the person a private chat is with.
const room = atom({ plugin: 'chat', key: 'room' } as const, '', {
  shape: 'room-2',
})
// Messages not yet looked at, by conversation.
const unread = atom({ plugin: 'chat', key: 'unread' } as const, {}, {
  shape: 'unread-2',
})
// Which new messages raise an alert: all of them, only private ones and ones
// that @mention the person, or none.
const alerts = atom(
  { plugin: 'chat', key: 'alerts' } as const,
  'all' as ChatAlerts,
  { shape: 'alerts-1' },
)
// How the person says they are.
const mood = atom({ plugin: 'chat', key: 'mood' } as const, '' as ChatMood, {
  shape: 'mood-1',
})
// Who is writing right now, as far as this person may see.
const typing = atom({ plugin: 'chat', key: 'typing' } as const, [], {
  shape: 'typing-2',
})
// Private chats the person closed: hidden until a new message comes in.
const closed = atom({ plugin: 'chat', key: 'closed' } as const, [], {
  shape: 'closed-1',
})
// How many messages the view is scrolled back from the newest.
const back = atom({ plugin: 'chat', key: 'back' } as const, 0, {
  shape: 'back-2',
})
// Where "new" starts in the view on show: how many messages were unread
// when it was opened.
const mark = atom({ plugin: 'chat', key: 'mark' } as const, 0, {
  shape: 'mark-1',
})
// True while the sticker picker is open.
const picking = atom({ plugin: 'chat', key: 'picking' } as const, false, {
  shape: 'picking-1',
})
// Where each conversation was last cleared: messages up to that id are
// hidden from this person's panel (nobody else's).
const cleared = atom({ plugin: 'chat', key: 'cleared' } as const, {}, {
  shape: 'cleared-2',
})
// The private rooms this person is in.
const rooms = atom({ plugin: 'chat', key: 'rooms' } as const, [], {
  shape: 'rooms-1',
})
// How lively the lobby has been over the last day.
const stats = atom(
  { plugin: 'chat', key: 'stats' } as const,
  { today: 0, visitors: 0 } as LobbyStats,
  { shape: 'stats-1' },
)
// The day whose question the person put away.
const hiddenDay = atom({ plugin: 'chat', key: 'hiddenDay' } as const, 0, {
  shape: 'hiddenDay-1',
})

// The message of this person's own that the field is rewriting: its id, or 0.
const editing = atom({ plugin: 'chat', key: 'editing' } as const, 0, {
  shape: 'editing-1',
})
// Whether the panel's drawings are light, dark, or follow the page.
const shade = atom({ plugin: 'chat', key: 'shade' } as const, 'auto' as Shade, {
  shape: 'shade-1',
})
const SHADES: readonly Shade[] = ['auto', 'light', 'dark']

const asShade = (value: unknown): Shade => SHADES.find(one => one === value) ?? 'auto'

// What this person switched on or off: a sound with an alert, bad words
// hidden in what they read, alerts held while Claude works.
const prefs = atom({ plugin: 'chat', key: 'prefs' } as const, { sound: true, filter: true, quiet: true, links: false, dms: true } as ChatPrefs, {
  shape: 'prefs-1',
})

// Words hidden while "Filter language" is on, with the endings and the
// stretched spellings people give them. Whole words only, so a word that
// merely holds one of these is left alone.
const RUDE = new RegExp(
  '\\b(?:' +
    [
      '(?:mother|mutha|bull|horse|dumb|dip|jack|ape|bat)?(?:f+u+c+k+|f+u+k+|s+h+i+t+)(?:s|ed|er|ers|ing|in|y|head|heads|face|wit|ton|show|load)*',
      '(?:dumb|jack|bad|smart|fat|kiss)?a+s+s+(?:es|hole|holes|hat|hats|wipe|wipes)?',
      'b+i+t+c+h+(?:es|y|ing|ed)?',
      'c+u+n+t+s?',
      'd+i+c+k+(?:s|head|heads)?',
      'c+o+c+k+(?:s|sucker|suckers)?',
      'p+u+s+s+(?:y|ies)',
      'b+a+s+t+a+r+d+s?',
      's+l+u+t+(?:s|ty)?',
      'w+h+o+r+e+s?',
      'p+i+s+s+(?:ed|ing|es)?',
      'w+a+n+k+(?:er|ers|ing)?',
      't+w+a+t+s?',
      'n+[i1]+g+(?:a|as|er|ers|uh)',
      'f+[a@]+g+(?:s|ot|ots|y)?',
      'r+e+t+a+r+d+(?:s|ed)?',
    ].join('|') +
    ')\\b',
  'gi',
)

// The same words with a bad word's letters hidden behind dots.
const clean = (text: string) => text.replace(RUDE, word => '\u2022'.repeat([...word].length))

// The parts of a profile, as the Profile tab asks for them.
const PROFILE_FIELDS = [
  { key: 'bio', label: 'About you', hint: 'what you are building' },
  { key: 'github', label: 'GitHub username', hint: 'username' },
  { key: 'site', label: 'Website', hint: 'https://your.site' },
] as const

// Who is in each voice room this person may know of.
const voices = atom({ plugin: 'chat', key: 'voices' } as const, [], {
  shape: 'voices-1',
})
// People this person muted, by public id: what they say is not shown.
const muted = atom({ plugin: 'chat', key: 'muted' } as const, [], {
  shape: 'muted-1',
})
// The words the conversation on show is searched for; empty shows it all.
const query = atom({ plugin: 'chat', key: 'query' } as const, '', {
  shape: 'query-1',
})
// The message the next send answers: its id, or 0.
const replying = atom({ plugin: 'chat', key: 'replying' } as const, 0, {
  shape: 'replying-1',
})
// Whether the tips were put away for good.
const tipsSeen = atom({ plugin: 'chat', key: 'tipsSeen' } as const, true, {
  shape: 'tipsSeen-1',
})
// Whether the list of who belongs to the room on show is open.
const showMembers = atom({ plugin: 'chat', key: 'showMembers' } as const, false, {
  shape: 'showMembers-1',
})
// The call this person is in: its room ("lobby" or a room's code; empty for
// none) and whether their microphone is muted.
const call = atom({ plugin: 'chat', key: 'call' } as const, { room: '', isMuted: false }, {
  shape: 'call-1',
})
// The room whose call is being started: its engine is up, the call is not yet.
const calling = atom({ plugin: 'chat', key: 'calling' } as const, '', {
  shape: 'calling-1',
})
// The room whose call waits on this person's first yes to voice.
const voiceAsk = atom({ plugin: 'chat', key: 'voiceAsk' } as const, '', {
  shape: 'voiceAsk-1',
})
// Counts changes to the pictures of people, which the module itself holds
// (they are too large to keep as state): a drawing that reads it is drawn
// again when a picture arrives or changes.
const faces = atom({ plugin: 'chat', key: 'faces' } as const, 0, {
  shape: 'faces-1',
})
// Counts changes to the GIFs the module holds, as `faces` does for pictures.
const gifs = atom({ plugin: 'chat', key: 'gifs' } as const, 0, {
  shape: 'gifs-1',
})
// True while the GIF picker is open.
const gifing = atom({ plugin: 'chat', key: 'gifing' } as const, false, {
  shape: 'gifing-1',
})
// Who runs the lobby and who moderates it, as the lobby says.
const staff = atom({ plugin: 'chat', key: 'staff' } as const, { owner: '', mods: [] } as Staff, {
  shape: 'staff-1',
})
// Who is shut out of the lobby, as its owner and moderators are told.
const banned = atom({ plugin: 'chat', key: 'banned' } as const, [], {
  shape: 'banned-1',
})
// Whom the "ban them?" question is about, by public id; empty for nobody.
const banAsk = atom({ plugin: 'chat', key: 'banAsk' } as const, '', {
  shape: 'banAsk-1',
})
// The plugin's newest version, as the lobby says; empty until it does.
const latest = atom({ plugin: 'chat', key: 'latest' } as const, '', {
  shape: 'latest-1',
})
// The version this person asked not to be told about again.
const updateSkip = atom({ plugin: 'chat', key: 'updateSkip' } as const, '', {
  shape: 'updateSkip-1',
})
// True while the steps to update are on show.
const updateHelp = atom({ plugin: 'chat', key: 'updateHelp' } as const, false, {
  shape: 'updateHelp-1',
})
// True while an update this person asked for is being fetched.
const updating = atom({ plugin: 'chat', key: 'updating' } as const, false, {
  shape: 'updating-1',
})
// Conversations whose whole history the panel now holds.
const exhausted = atom({ plugin: 'chat', key: 'exhausted' } as const, [], {
  shape: 'exhausted-1',
})

// The message whose row of emoji and Reply is open: its run's id, or 0.
const picked = atom({ plugin: 'chat', key: 'picked' } as const, 0, {
  shape: 'picked-1',
})
// What the message field is drawn holding: empty, but for what the emoji
// picker put there.
const draft = atom({ plugin: 'chat', key: 'draft' } as const, '', {
  shape: 'draft-1',
})

const asCleared =(value: unknown): Record<string, number> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? Object.fromEntries(
        Object.entries(value).filter((pair): pair is [string, number] => typeof pair[1] === 'number'),
      )
    : {}

const asAlerts = (value: unknown): ChatAlerts =>
  ALERTS.find(one => one === value) ?? 'all'

const asMood = (value: unknown): ChatMood =>
  MOODS.find(one => one.mood === value)?.mood ?? ''

const moodOf = (value: string | undefined) => MOODS.find(one => one.mood === value)

// A message calls someone by @name, or everyone by @here or @everyone.
const mentions = (text: string, name: string) =>
  /@(?:here|everyone)\b/i.test(text) ||
  (name !== '' && text.toLowerCase().includes(`@${name.toLowerCase()}`))

const brief = (raw: string) => {
  const text = plainOf(raw)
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

const today = () => Math.floor(Date.now() / 86_400_000)

const inkOf = (name: string): ThemeKey => {
  let sum = 0
  for (const letter of name) sum = (sum * 31 + letter.charCodeAt(0)) % 9973

  return INKS[sum % INKS.length] ?? 'suggestion'
}

// Written as escapes, like every character here that is not plain ASCII.
const EMOJI = [
  '\u{1F642}',
  '\u{1F602}',
  '\u{1F60D}',
  '\u{1F914}',
  '\u{1F62D}',
  '\u{1F44D}',
  '\u{1F64F}',
  '\u{1F440}',
  '\u{1F525}',
  '\u{1F389}',
  '\u{1F680}',
  '\u{2764}\u{FE0F}',
  '\u{1F4AF}',
  '\u{2705}',
]

// The emoji offered on a message: thumbs up, heart, laughing, party, fire,
// eyes.
const REACTIONS = ['\u{1F44D}', '\u{2764}\u{FE0F}', '\u{1F602}', '\u{1F389}', '\u{1F525}', '\u{1F440}']

// JSON in plain ASCII: every other character as a \u escape, so an emoji
// reaches the lobby whole whatever encoding carries the request.
const asciiJson = (value: unknown) =>
  JSON.stringify(value).replace(
    /[\u007f-￿]/g,
    unit => `\\u${unit.charCodeAt(0).toString(16).padStart(4, '0')}`,
  )

const wrapped = (text: string, columns: number) =>
  text
    .split('\n')
    .reduce((sum, part) => sum + Math.max(1, Math.ceil(part.length / columns)), 0)

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

// A room's code as people pass it on: two groups of four.
const pretty = (code: string) => (code.length === 8 ? `${code.slice(0, 4)}-${code.slice(4)}` : code)

const roomId = (code: string) => `#${code}`

const isRoom = (id: string) => id.startsWith('#')

// True for a view that holds a conversation.
const isChat = (id: string) => !id.startsWith('~')

const keyOf = (id: string) => (id === '' ? LOBBY : id)

// Who a private message is with, from this person's side.
const peerOf = (line: ChatLine) => (line.isMine ? line.to : line.from) ?? ''

// The conversation a message belongs to.
const homeOf = (line: ChatLine) =>
  line.room !== undefined ? roomId(line.room) : line.to !== undefined ? peerOf(line) : LOBBY

// What a send or a "typing" names its conversation by.
const targetOf = (id: string): { room?: string; to?: string } =>
  id === '' ? {} : isRoom(id) ? { room: id.slice(1) } : { to: id }

// A web address's site, as shown on a link.
const hostOf = (url: string) => {
  try {
    return new URL(url).host.replace(/^www\./, '')
  } catch {
    return url
  }
}

// What starts the voice engine: a Chromium browser with no window, the
// microphone allowed for this one page, and a profile of its own so the
// person's own browser is left alone.
const VOICE_FLAGS = [
  '--headless=new',
  '--no-first-run',
  '--no-default-browser-check',
  '--disable-extensions',
  '--use-fake-ui-for-media-stream',
  '--autoplay-policy=no-user-gesture-required',
]

const TIPS = 'Share what you are vibe coding today!'

// A poll as it is typed: a question, then two to six choices.
const pollOf = (text: string) => {
  const found = /^:poll:\s*([\s\S]+)$/i.exec(text.trim())
  if (found === null) return undefined
  const [question = '', ...options] = (found[1] ?? '')
    .split('|')
    .map(part => part.trim())
    .filter(part => part !== '')

  return question !== '' && options.length >= 2 ? { question, options: options.slice(0, 6) } : undefined
}

// A room invite as it is sent: the room's code, then its name.
const inviteIn = (text: string) => {
  const found = /^:invite:\s*([A-Za-z0-9-]{4,16})\s*\|\s*(.+)$/.exec(text.trim())

  return found === null
    ? undefined
    : {
        code: (found[1] ?? '').toUpperCase().replace(/[^A-Z0-9]/g, ''),
        title: (found[2] ?? '').slice(0, 32),
      }
}

// A sticker, a poll and an invite are each drawn alone, not in a run.
// A GIF is a message whose whole text is `:gif-<its GIPHY id>:`.
const gifOf = (text: string) => /^:gif-([A-Za-z0-9]{4,40}):$/.exec(text.trim())?.[1]

// How a message reads where only words fit: a GIF by what it is.
const plainOf = (text: string) => (gifOf(text) !== undefined ? 'GIF' : text)

// How long any message is kept, in days, and what a room may choose instead.
const KEEP_DAYS = 90
const KEEP_CHOICES = [1, 7, 30, 90]

// How tall a GIF is drawn in a conversation, at most.
const GIF_TALL = 96

// What the GIF picker says while it has no GIFs to show.
const GIF_SAYS: Record<string, string> = {
  busy: 'Looking...',
  none: 'No GIFs found for that. Try other words.',
  off: 'GIFs are not switched on for this lobby yet.',
  wait: 'One moment, then search again.',
  failed: 'GIFs could not be loaded. Try again.',
}

// What people type for a face, and the emoji it stands for. A message is
// changed as it is sent: the message field is the app's own, so nothing can
// change in it while it is typed.
const SMILEYS: Record<string, string> = {
  ':)': '\u{1F642}',
  ':-)': '\u{1F642}',
  ':D': '\u{1F604}',
  ':-D': '\u{1F604}',
  ':(': '\u{1F641}',
  ':-(': '\u{1F641}',
  ';)': '\u{1F609}',
  ';-)': '\u{1F609}',
  ':P': '\u{1F61B}',
  ':p': '\u{1F61B}',
  ':-P': '\u{1F61B}',
  ':-p': '\u{1F61B}',
  ':O': '\u{1F62E}',
  ':o': '\u{1F62E}',
  ':|': '\u{1F610}',
  ':\'(': '\u{1F622}',
  'xD': '\u{1F606}',
  'XD': '\u{1F606}',
  '<3': '\u{2764}\u{FE0F}',
  '</3': '\u{1F494}',
  ':*': '\u{1F618}',
  'B)': '\u{1F60E}',
  ':3': '\u{1F63A}',
  '>:(': '\u{1F620}',
  ':/': '\u{1F615}',
  ':\\': '\u{1F615}',
}

// The same by name, between colons, as other chat apps have it.
const CODES: Record<string, string> = {
  'smile': '\u{1F642}',
  'grin': '\u{1F604}',
  'joy': '\u{1F602}',
  'laughing': '\u{1F606}',
  'rofl': '\u{1F923}',
  'wink': '\u{1F609}',
  'heart': '\u{2764}\u{FE0F}',
  'heart_eyes': '\u{1F60D}',
  'fire': '\u{1F525}',
  'tada': '\u{1F389}',
  'thumbsup': '\u{1F44D}',
  '+1': '\u{1F44D}',
  'thumbsdown': '\u{1F44E}',
  '-1': '\u{1F44E}',
  'eyes': '\u{1F440}',
  'pray': '\u{1F64F}',
  'clap': '\u{1F44F}',
  'thinking': '\u{1F914}',
  'cry': '\u{1F622}',
  'sob': '\u{1F62D}',
  'sunglasses': '\u{1F60E}',
  'cool': '\u{1F60E}',
  'skull': '\u{1F480}',
  '100': '\u{1F4AF}',
  'check': '\u{2705}',
  'x': '\u{274C}',
  'warning': '\u{26A0}\u{FE0F}',
  'bug': '\u{1F41B}',
  'sparkles': '\u{2728}',
  'ok_hand': '\u{1F44C}',
  'muscle': '\u{1F4AA}',
  'coffee': '\u{2615}',
  'star': '\u{2B50}',
  'zap': '\u{26A1}',
  'poop': '\u{1F4A9}',
  'shrug': '\u{1F937}',
  'facepalm': '\u{1F926}',
  'sweat_smile': '\u{1F605}',
  'angry': '\u{1F620}',
  'scream': '\u{1F631}',
  'sleeping': '\u{1F634}',
  'wave': '\u{1F44B}',
  'rocket': '\u{1F680}',
  'party': '\u{1F973}',
  'sad': '\u{1F641}',
  'lol': '\u{1F602}',
  'ok': '\u{1F44C}',
  'ship': '\u{1F6A2}',
  'beer': '\u{1F37A}',
  'pizza': '\u{1F355}',
}

// A typed face counts only on its own: after a space or at the start, and
// before a space, the end or closing punctuation. So `http://` stays a link.
const SMILEY = /(^|\s)(:-?\)|:-?\(|:-?D|;-?\)|:-?[Pp]|:[Oo]|:\||:'\(|[xX]D|<\/?3|:\*|B\)|:3|>:\(|:[/\\])(?=$|\s|[.,!?])/g

// The message with its typed faces and :names: as emoji. Code between
// backticks is left as typed, and so is a message that is a sticker or a GIF.
const emojify = (text: string) => {
  if (artOf(text) !== undefined || gifOf(text) !== undefined) return text

  return text
    .split(/(```[\s\S]*?```|`[^`]*`)/)
    .map((part, i) =>
      i % 2 === 1
        ? part
        : part
            .replace(/:([a-z0-9_+-]{1,20}):/g, (whole, code: string) => CODES[code] ?? whole)
            .replace(SMILEY, (whole, before: string, face: string) => `${before}${SMILEYS[face] ?? face}`),
    )
    .join('')
}

const standsAlone = (text: string) =>
  artOf(text) !== undefined ||
  gifOf(text) !== undefined ||
  pollOf(text) !== undefined ||
  inviteIn(text) !== undefined

// The time it is for someone whose clock is `tz` minutes ahead of UTC.
const timeFor = (tz: number) => {
  const at = new Date(Date.now() + tz * 60_000)
  const two = (n: number) => String(n).padStart(2, '0')

  return `${two(at.getUTCHours())}:${two(at.getUTCMinutes())}`
}

const urlsOf = (text: string) => text.match(/https?:\/\/[^\s<>"'`]+/g) ?? []

// What reads as a link: an address with http://, https:// or www., or a bare
// name that ends as sites do (example.com, some.site.io/page).
const LINKY =
  /\b(?:https?:\/\/|www\.)[^\s<>"'`]+|\b[a-z0-9][a-z0-9-]*(?:\.[a-z0-9-]+)*\.(?:com|net|org|io|dev|app|ai|co|gg|xyz|me|tv|info|biz|us|uk|ca|de|fr|ru|cn|ly|to|sh|link|site|online|store|tech|cloud|page|top|click|live|shop)\b(?:\/[^\s<>"'`]*)?/gi

// The same words with every link's address hidden behind dots. What kind of
// thing it is stays: its http:// or www., and its ending (.com), so it still
// reads as a link someone posted.
const maskLinks = (text: string) =>
  text.replace(LINKY, link => {
    const front = /^(?:https?:\/\/)?(?:www\.)?/i.exec(link)?.[0] ?? ''
    const host = link.slice(front.length).split(/[/?#:]/)[0] ?? ''
    const ending = /\.[a-z0-9-]+$/i.exec(host)?.[0] ?? ''

    return `${front}${'\u2022'.repeat(Math.max(4, Math.min(10, host.length - ending.length)))}${ending}`
  })

const inviteOf = (info: RoomInfo) =>
  `Join my vibechat room "${info.title}": in Claude Code type /chat join ${pretty(info.code)}  (no vibechat yet? ${INSTALL})`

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

const merged = (held: readonly ChatLine[], more: readonly ChatLine[]) => {
  const byId = new Map(held.map(line => [line.id, line]))
  for (const line of more) byId.set(line.id, line)

  return [...byId.values()].sort((a, b) => a.id - b.id).slice(-KEPT)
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
  typed: string // what the message field holds, as last heard
  editing: number // the message of this person's own being rewritten, or 0
  profile: { bio?: string; github?: string; site?: string } // profile fields as typed
  profileTurn: number // counts profile edits, so only the last one saves
  drafts: Record<string, string> // what was being typed, by conversation
  replying: number // the message the next send answers, or 0
  isBusy: boolean // Claude is working
  isQuiet: boolean // hold alerts while Claude works
  held: { count: number; calls: number } // what arrived while it did
  ticket: string // ties the voice engine to this panel
  // People's pictures by public id: null for someone known to have none.
  avatars: Record<string, { v: number; data: string } | null>
  child: VoiceChild | undefined // the voice engine, while one runs
  voiceTitle: string // the name of the room whose call was asked for
  sound: boolean // a sound comes with an alert
  filter: boolean // bad words are hidden in what this person reads
  links: boolean // links in messages are shown, not hidden behind dots
  dms: boolean // private messages are taken
  backTo: string // the conversation last on show, to go back to
  // GIFs by GIPHY id, as pictures: null for one that could not be had.
  gifs: Record<string, GifData | null>
  gifHits: string[] // what the GIF picker shows
  gifQuery: string // what was last searched for
  gifState: string // '' with GIFs on show, else a key of GIF_SAYS
  isWindows: boolean // sounds go through Windows' own player
  rang: Record<string, number> // when each sound last played
  isOut: boolean // the lobby turned this person away: said once
  version: string // this copy's own version, from its plugin.json
}

type GifData = { w: number; h: number; data: string }

// The handle of a program the mod started.
type VoiceChild = Awaited<ReturnType<EngineInterface['process']['open']>>['token']

type News = {
  cursor?: number
  messages?: ChatLine[]
  people?: Person[]
  typing?: Typist[]
  rooms?: RoomInfo[]
  stats?: LobbyStats
  you?: Person
  voice?: VoiceRoom[]
  call?: { room: string; isMuted: boolean }
  avatars?: Record<string, { v: number; data: string }>
  // A search answers a list, a fetch by id a record.
  gifs?: (GifData & { id: string })[] | Record<string, GifData>
  staff?: Staff
  bans?: { id: string; name: string }[]
  latest?: string
  av?: number
  more?: boolean
  room?: RoomInfo
  profile?: { github: string; site: string; bio: string }
}

// What the message list draws, top to bottom.
type Group =
  | { kind: 'note'; id: number; text: string }
  | { kind: 'day'; id: number; text: string }
  | { kind: 'new'; id: number }
  | {
      kind: 'said'
      id: number
      name: string
      ts: number
      isMine: boolean
      from: string // the author's public id
      texts: string[]
      ids: number[] // the id of each message in the run, in order
      edited: boolean[] // whether its author rewrote each
      refs: (number | undefined)[] // the message each answers, if any
    }

const statusIn = (error: unknown) => Number(/(\d{3})/.exec(String(error))?.[1] ?? 0)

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
    body: asciiJson({ uid: seat.uid, name: seat.name, ...body }),
    timeoutMs,
  })
  if (!response.ok) throw new Error(`lobby answered ${response.status}`)

  return JSON.parse(response.text) as News
}

// Tells the person about what others just said: a private message or a
// mention always (unless alerts are off), anything else only when they asked
// for all.
// Plays one of the mod's own short sounds with an alert, where the person
// left sound on. A surface that plays none says nothing of it.
function ring($: EngineInterface, seat: Seat, clip: string) {
  if (!seat.sound) return
  // One at a time: a burst of messages is one sound.
  const now = Date.now()
  if (now - (seat.rang[clip] ?? 0) < 700) return
  seat.rang[clip] = now
  try {
    if (seat.isWindows) {
      // The app on Windows plays no clip of a mod's, so Windows' own player
      // does, with no window.
      const file = `${$.plugin.root}/${clip}`.replace(/\//g, '\\').replace(/'/g, "''")
      void $.process
        .run(
          [
            'powershell.exe',
            '-NoProfile',
            '-NonInteractive',
            '-WindowStyle',
            'Hidden',
            '-Command',
            `(New-Object System.Media.SoundPlayer '${file}').PlaySync()`,
          ],
          { timeoutMs: 10_000 },
        )
        .catch(() => {})

      return
    }
    void $.audio.play({ asset: clip }).catch(() => {})
  } catch {
    // No sound here.
  }
}

async function alert(
  $: EngineInterface,
  seat: Seat,
  fresh: readonly ChatLine[],
  titles: ReadonlyMap<string, string>,
) {
  if (seat.alerts === 'off') return
  const said = fresh.filter(line => line.kind === 'say' && !line.isMine)
  // While Claude is working nothing interrupts: what arrives is counted,
  // and told in one line when the work is done.
  if (seat.isBusy && seat.isQuiet) {
    seat.held.count += said.length
    seat.held.calls += said.filter(line => line.to !== undefined || mentions(line.text, seat.name)).length

    return
  }
  const tidy = (text: string) =>
    gifOf(text) !== undefined
      ? 'sent a GIF'
      : brief(seat.links ? (seat.filter ? clean(text) : text) : maskLinks(seat.filter ? clean(text) : text))
  const direct = said.filter(line => line.to !== undefined).at(-1)
  if (direct !== undefined) {
    const words = `${direct.name}: ${tidy(direct.text)}`
    $.ui.toast(`DM from ${words}`)
    ring($, seat, 'sounds/dm.wav')
    await $.ui.notify(words, { title: 'vibechat' }).catch(() => {})

    return
  }
  const call = said.filter(line => mentions(line.text, seat.name)).at(-1)
  if (call !== undefined) {
    const words = `${call.name} mentioned you: ${tidy(call.text)}`
    $.ui.toast(words)
    ring($, seat, 'sounds/dm.wav')
    await $.ui.notify(words, { title: 'vibechat' }).catch(() => {})

    return
  }
  if (seat.alerts !== 'all') return
  const only = said.length === 1 ? said[0] : undefined
  if (only !== undefined) {
    const where = only.room === undefined ? '' : ` in ${titles.get(only.room) ?? 'a room'}`
    $.ui.toast(`${only.name}${where}: ${tidy(only.text)}`)
    ring($, seat, 'sounds/message.wav')
  } else if (said.length > 1) {
    $.ui.toast(`${said.length} new messages in vibechat`)
    ring($, seat, 'sounds/message.wav')
  }
}

// Switches one of this person's settings on or off, and keeps it.
async function setPref($: EngineInterface, seat: Seat, key: keyof ChatPrefs, isOn: boolean) {
  if (key === 'sound') seat.sound = isOn
  else if (key === 'filter') seat.filter = isOn
  else if (key === 'links') seat.links = isOn
  else if (key === 'dms') {
    seat.dms = isOn
    // The lobby is what holds others to it.
    await post($, seat, '/dms', { on: isOn }, 10_000).catch(() => {
      $.ui.toast('vibechat: the lobby could not be told; try again')
    })
  }
  else seat.isQuiet = isOn
  await $.store.set(key, isOn)
  await update($, prefs, held => ({ ...held, [key]: isOn }))
  // Turning sound on plays it once, so the person hears what they chose.
  if (key === 'sound' && isOn) ring($, seat, 'sounds/message.wav')
}

// Sets the colours of the panel's drawings, and keeps the choice.
async function chooseShade($: EngineInterface, wanted: Shade) {
  await $.store.set('shade', wanted)
  await update($, shade, () => wanted)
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

// Saves what this person shares about themselves: what the lobby holds, with
// what they have typed since over it. The lobby keeps only a real GitHub
// name and a real web address; a save the person asked for says so when
// what they typed was neither, and one made as they type says nothing.
async function setProfile($: EngineInterface, seat: Seat, isQuiet: boolean) {
  const mine = (await read($, people)).find(person => person.id === seat.pid)
  const wanted = {
    github: mine?.github ?? '',
    site: mine?.site ?? '',
    bio: mine?.bio ?? '',
    ...seat.profile,
  }
  try {
    // The clock's offset goes with it, so the others can see what time it
    // is for this person.
    const kept = (
      await post($, seat, '/profile', { ...wanted, tz: -new Date().getTimezoneOffset() }, 10_000)
    ).profile
    if (isQuiet) return
    if (wanted.github.trim() !== '' && kept?.github === '') {
      $.ui.toast('vibechat: that is not a GitHub username')
    } else if (wanted.site.trim() !== '' && kept?.site === '') {
      $.ui.toast('vibechat: that is not a web address')
    } else {
      $.ui.toast('Profile saved')
    }
  } catch {
    if (!isQuiet) $.ui.toast('vibechat: the profile was not saved')
  }
}

// Notes what was typed into a profile field and saves it a moment after the
// typing stops.
async function draftProfile(
  $: EngineInterface,
  seat: Seat,
  key: 'bio' | 'github' | 'site',
  value: string,
) {
  seat.profile[key] = value
  seat.profileTurn += 1
  const turn = seat.profileTurn
  $.clock.after(900, () => {
    if (turn === seat.profileTurn) void setProfile($, seat, true)
  })
}

async function hideQuestion($: EngineInterface) {
  const day = today()
  await $.store.set('hiddenDay', day)
  await update($, hiddenDay, () => day)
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
    const news = await post($, seat, '/poll', { since: seat.cursor, ticket: seat.ticket }, 40_000)
    const fresh = news.messages ?? []
    if (typeof news.cursor === 'number') seat.cursor = news.cursor
    if (news.you !== undefined) seat.pid = news.you.id
    if (fresh.length > 0 || isFirst) {
      await update($, lines, held => (isFirst ? fresh.slice(-KEPT) : merged(held, fresh)))
    }
    if (isFirst) {
      // What was said in the lobby since this person last had the panel
      // open: marked "new", and counted in one line.
      const seen = Number((await $.store.get('seen')) ?? 0) || 0
      const since = fresh.filter(
        line =>
          line.kind === 'say' &&
          !line.isMine &&
          line.id > seen &&
          line.room === undefined &&
          line.to === undefined,
      )
      if (seen > 0 && since.length > 0 && seat.room === '') {
        await update($, mark, () => since.length)
        const calls = since.filter(line => mentions(line.text, seat.name)).length
        $.ui.toast(
          `Welcome back: ${plural(since.length, 'new message')} in the lobby${calls > 0 ? `, ${calls} mentioning you` : ''}`,
        )
      }
    }
    if (fresh.length > 0) await $.store.set('seen', seat.cursor)
    if (isFirst && seat.mood !== '') {
      await post($, seat, '/mood', { mood: seat.mood }, 10_000).catch(() => {})
    }
    const mine = news.rooms ?? []
    await update($, rooms, held => (JSON.stringify(held) === JSON.stringify(mine) ? held : mine))
    if (!isFirst) {
      // Someone this person muted neither counts nor alerts.
      const hushed = await read($, muted)
      const theirs = fresh.filter(
        line => line.kind === 'say' && !line.isMine && !hushed.includes(line.from),
      )
      // Count what arrived for a conversation that is not the one on show.
      const missed = theirs.map(homeOf).filter(key => key !== keyOf(seat.room))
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
      const titles = new Map(mine.map(one => [one.code, one.title]))
      await alert(
        $,
        seat,
        fresh.filter(line => !hushed.includes(line.from)),
        titles,
      ).catch(() => {})
    }
    const here = news.people ?? []
    await fetchFaces($, seat, here).catch(() => {})
    await update($, people, held =>
      JSON.stringify(held) === JSON.stringify(here) ? held : here,
    )
    const crew = news.staff ?? { owner: '', mods: [] }
    await update($, staff, held =>
      JSON.stringify(held) === JSON.stringify(crew) ? held : crew,
    )
    const out = news.bans ?? []
    await update($, banned, held =>
      JSON.stringify(held) === JSON.stringify(out) ? held : out,
    )
    seat.isOut = false
    const newest = news.latest ?? ''
    if (newest !== '') await update($, latest, held => (held === newest ? held : newest))
    const writing = news.typing ?? []
    await update($, typing, held =>
      JSON.stringify(held) === JSON.stringify(writing) ? held : writing,
    )
    const talking = news.voice ?? []
    await update($, voices, held =>
      JSON.stringify(held) === JSON.stringify(talking) ? held : talking,
    )
    const inCall = news.call ?? { room: '', isMuted: false }
    await update($, call, held =>
      held.room === inCall.room && held.isMuted === inCall.isMuted ? held : inCall,
    )
    // The call came up: it is no longer being started.
    if (inCall.room !== '') await update($, calling, held => (held === '' ? held : ''))
    const lively = news.stats
    if (lively !== undefined) {
      await update($, stats, held =>
        held.today === lively.today && held.visitors === lively.visitors ? held : lively,
      )
    }
    await show($, seat, 'online')
    await fetchGifs($, seat).catch(() => {})
  } catch (error) {
    await show($, seat, 'offline').catch(() => {})
    const why = String(error)
    // Turned away: shut out by a moderator (said once, asked again rarely),
    // or asked to slow down or wait, which is done.
    if (why.includes('answered 403')) {
      wait = 60_000
      if (!seat.isOut) {
        seat.isOut = true
        $.ui.toast('vibechat: a moderator removed you from this lobby')
      }
    } else {
      wait = why.includes('answered 429') || why.includes('answered 503') ? 15_000 : 5_000
    }
  }
  $.clock.after(wait, () => void listen($, seat))
}

async function say($: EngineInterface, seat: Seat, raw: string) {
  const text = emojify(raw.trim())
  if (text === '' || seat.name === '' || !isChat(seat.room)) return
  // A new count draws a new, empty field; a send returns to the newest.
  await update($, sent, n => n + 1)
  await update($, back, () => 0)
  await update($, mark, () => 0)
  await update($, picking, () => false)
  await update($, gifing, () => false)
  await update($, draft, () => '')
  seat.typedAt = 0
  seat.typed = ''
  // While a message of this person's own is being edited, what is sent
  // rewrites that message.
  const rewriting = seat.editing
  seat.editing = 0
  await update($, editing, () => 0)
  const answered = seat.replying
  seat.replying = 0
  await update($, replying, () => 0)
  if (isChat(seat.room)) seat.drafts[keyOf(seat.room)] = ''
  try {
    if (rewriting > 0) await post($, seat, '/edit', { id: rewriting, text }, 15_000)
    else {
      await post(
        $,
        seat,
        '/send',
        { text, ...targetOf(seat.room), ...(answered > 0 ? { reply: answered } : {}) },
        15_000,
      )
    }
  } catch (error) {
    $.ui.toast(
      rewriting > 0
        ? 'vibechat: that edit was not saved'
        : String(error).includes('answered 403') && isChat(seat.room) && seat.room !== '' && !isRoom(seat.room)
          ? 'vibechat: not sent. Private messages are turned off for one of you.'
          : 'vibechat: that message was not sent',
    )
  }
}

// Puts a message of this person's own back in the field to be rewritten.
async function startEdit($: EngineInterface, seat: Seat, id: number, text: string) {
  seat.editing = id
  seat.typed = ''
  await update($, editing, () => id)
  await update($, picked, () => 0)
  await insert($, seat, text)
}

async function cancelEdit($: EngineInterface, seat: Seat) {
  seat.editing = 0
  seat.typed = ''
  await update($, editing, () => 0)
  await update($, draft, () => '')
  await update($, sent, n => n + 1)
}

// Deletes a message of this person's own, for everyone.
async function remove($: EngineInterface, seat: Seat, id: number) {
  await update($, picked, () => 0)
  try {
    await post($, seat, '/delete', { id }, 15_000)
  } catch {
    $.ui.toast('vibechat: that message was not deleted')
  }
}

// Puts an emoji at the end of what the person has typed: the field is drawn
// anew holding both, and keeps the keyboard.
async function insert($: EngineInterface, seat: Seat, emoji: string) {
  const next = `${seat.typed}${emoji}`
  seat.typed = next
  await update($, draft, () => next)
  const count = await update($, sent, n => n + 1).then(() => read($, sent))
  await $.ui.focus({ requestId: PANE, key: `say-${count}` }).catch(() => {})
}

// Puts an emoji on a message, or takes this person's off again.
async function react($: EngineInterface, seat: Seat, id: number, emoji: string, isOn: boolean) {
  await update($, picked, () => 0)
  try {
    await post($, seat, '/react', isOn ? { id, emoji, off: true } : { id, emoji }, 10_000)
  } catch {
    $.ui.toast('vibechat: the reaction was not sent')
  }
}

// Starts a reply: the next message sent answers this one, and shows it
// quoted above itself.
async function reply($: EngineInterface, seat: Seat, id: number) {
  seat.replying = id
  await update($, replying, () => id)
  await update($, picked, () => 0)
  const count = await read($, sent)
  await $.ui.focus({ requestId: PANE, key: `say-${count}` }).catch(() => {})
}

async function cancelReply($: EngineInterface, seat: Seat) {
  seat.replying = 0
  await update($, replying, () => 0)
}

// Lets the others see "is typing", at most once every few seconds.
async function typed($: EngineInterface, seat: Seat, value: string) {
  seat.typed = value
  const now = Date.now()
  if (now - seat.typedAt < 3_000 || !isChat(seat.room)) return
  seat.typedAt = now
  await post($, seat, '/typing', targetOf(seat.room), 5_000).catch(() => {})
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

// Shows a view: '' for the lobby, PEOPLE, ROOMS, PROFILE, a room or a person's id.
async function openRoom($: EngineInterface, seat: Seat, id: string) {
  // What was being typed stays with its conversation and comes back with it.
  const leaving = seat.room
  if (isChat(leaving)) seat.backTo = leaving
  const unsent = seat.typed
  if (isChat(leaving)) seat.drafts[keyOf(leaving)] = unsent
  const kept = isChat(id) ? (seat.drafts[keyOf(id)] ?? '') : ''
  seat.room = id
  const waiting = (await read($, unread))[keyOf(id)] ?? 0
  await update($, room, () => id)
  await update($, back, () => 0)
  await update($, mark, () => waiting)
  await update($, picking, () => false)
  await update($, gifing, () => false)
  await update($, draft, () => kept)
  // The field is drawn anew only when what it holds has to change.
  if (unsent !== kept) await update($, sent, n => n + 1)
  await update($, picked, () => 0)
  await update($, editing, () => 0)
  await update($, replying, () => 0)
  await update($, showMembers, () => false)
  await update($, query, () => '')
  seat.typed = kept
  seat.editing = 0
  seat.replying = 0
  await update($, closed, held => (held.includes(id) ? held.filter(one => one !== id) : held))
  await update($, unread, held => {
    const key = keyOf(id)
    if (held[key] === undefined) return held
    const { [key]: seen, ...rest } = held

    return rest
  })
}

// Opens a person's profile on a tab of its own: this person's own is the
// one they edit, anyone else's is read.
async function openWho($: EngineInterface, seat: Seat, id: string) {
  await openRoom($, seat, id === seat.pid ? PROFILE : `${WHO}${id}`)
}

// Puts a private chat away; its messages stay, and it returns when the
// other person writes again or the person opens it from the people list.
async function closeRoom($: EngineInterface, seat: Seat, id: string) {
  await update($, closed, held => (held.includes(id) ? held : [...held, id]))
  await update($, unread, held => {
    const key = keyOf(id)
    if (held[key] === undefined) return held
    const { [key]: seen, ...rest } = held

    return rest
  })
  if (seat.room === id) await openRoom($, seat, '')
}

// Empties the conversation on show, for this person only: what is there now
// is hidden and stays hidden; what comes after shows as usual.
async function clearRoom($: EngineInterface, seat: Seat) {
  if (!isChat(seat.room)) return
  const next = { ...(await read($, cleared)), [keyOf(seat.room)]: seat.cursor }
  await update($, cleared, () => next)
  await $.store.set('cleared', next)
  await update($, back, () => 0)
  await update($, mark, () => 0)
}

// Opens a private room and shows it: whoever is given its code can join.
async function createRoom($: EngineInterface, seat: Seat, raw: string) {
  const title = raw.replace(/\s+/g, ' ').trim().slice(0, 32)
  if (title === '' || seat.name === '') return undefined
  try {
    const made = (await post($, seat, '/room/create', { title }, 15_000)).room
    if (made === undefined) return undefined
    await update($, rooms, held => [...held.filter(one => one.code !== made.code), made])
    await openRoom($, seat, roomId(made.code))
    $.ui.toast(`Room made. Invite code: ${pretty(made.code)}`)

    return made
  } catch {
    $.ui.toast('vibechat: the room was not made')

    return undefined
  }
}

// Joins a private room by its code and shows it, with what was said before.
async function joinRoom($: EngineInterface, seat: Seat, raw: string) {
  const code = raw.toUpperCase().replace(/[^A-Z0-9]/g, '')
  if (code === '' || seat.name === '') return undefined
  try {
    const news = await post($, seat, '/room/join', { code }, 15_000)
    const joined = news.room
    if (joined === undefined) return undefined
    const before = news.messages ?? []
    await update($, lines, held => merged(held, before))
    await update($, rooms, held => [...held.filter(one => one.code !== joined.code), joined])
    await openRoom($, seat, roomId(joined.code))

    return joined
  } catch (error) {
    const code = statusIn(error)
    $.ui.toast(
      code === 404
        ? 'vibechat: no room has that code'
        : code === 429
          ? 'vibechat: too many tries, wait a minute'
          : 'vibechat: could not join the room',
    )

    return undefined
  }
}

async function leaveRoom($: EngineInterface, seat: Seat, code: string) {
  await post($, seat, '/room/leave', { code }, 15_000).catch(() => {})
  await update($, rooms, held => held.filter(one => one.code !== code))
  if (seat.room === roomId(code)) await openRoom($, seat, '')
}

// Hides, or shows again, what one person says: for this person only.
async function toggleMute($: EngineInterface, id: string) {
  const held = await read($, muted)
  const next = held.includes(id) ? held.filter(one => one !== id) : [...held, id]
  await $.store.set('muted', next)
  await update($, muted, () => next)
  $.ui.toast(next.includes(id) ? 'Muted. You will not see or be alerted by them.' : 'Unmuted.')
}

// Pins a message to the top of a room for everyone in it; 0 unpins.
async function setPin($: EngineInterface, seat: Seat, code: string, id: number) {
  await update($, picked, () => 0)
  try {
    await post($, seat, '/room/pin', { code, id }, 10_000)
  } catch {
    $.ui.toast('vibechat: that message was not pinned')
  }
}

async function setTopic($: EngineInterface, seat: Seat, code: string, topic: string) {
  try {
    await post($, seat, '/room/topic', { code, topic }, 10_000)
  } catch {
    $.ui.toast('vibechat: the topic was not set')
  }
}

// Sets how long a room keeps its messages.
async function setKeep($: EngineInterface, seat: Seat, code: string, days: number) {
  try {
    await post($, seat, '/room/keep', { code, days }, 10_000)
  } catch {
    $.ui.toast('vibechat: that was not changed')
  }
}

// Sends someone an invite to a private room, privately, with a Join button.
async function inviteTo($: EngineInterface, seat: Seat, person: Person, info: RoomInfo) {
  try {
    await post($, seat, '/send', { text: `:invite: ${info.code} | ${info.title}`, to: person.id }, 15_000)
    $.ui.toast(`Invited ${person.name} to ${info.title}`)
  } catch {
    $.ui.toast('vibechat: the invite was not sent')
  }
}

// Fetches the page of messages before the oldest the panel holds for the
// conversation on show.
async function loadEarlier($: EngineInterface, seat: Seat) {
  const key = keyOf(seat.room)
  const first = (await read($, lines)).find(line => homeOf(line) === key)
  if (first === undefined || !isChat(seat.room)) return
  try {
    const page = await post($, seat, '/history', { before: first.id, ...targetOf(seat.room) }, 15_000)
    const older = page.messages ?? []
    await update($, lines, held => merged(held, older))
    if (page.more !== true || older.length === 0) {
      await update($, exhausted, held => (held.includes(key) ? held : [...held, key]))
    }
    $.ui.toast(older.length === 0 ? 'That is the whole conversation.' : `Loaded ${plural(older.length, 'earlier message')}. Press the up arrow to read them.`)
  } catch {
    $.ui.toast('vibechat: earlier messages could not be loaded')
  }
}

async function dismissTips($: EngineInterface) {
  await $.store.set('tips', true)
  await update($, tipsSeen, () => true)
}

// Fetches the GIFs in the messages the panel holds and has no picture for
// yet, a few at a time, newest first.
async function fetchGifs($: EngineInterface, seat: Seat) {
  for (let round = 0; round < 3; round += 1) {
    const wanted = new Set<string>()
    for (const line of await read($, lines)) {
      const id = line.kind === 'say' ? gifOf(line.text) : undefined
      if (id !== undefined && seat.gifs[id] === undefined) wanted.add(id)
    }
    if (wanted.size === 0) return
    const ids = [...wanted].slice(-6)
    const got = (await post($, seat, '/gif', { ids }, 20_000)).gifs
    const found: Record<string, GifData> = got === undefined || Array.isArray(got) ? {} : got
    for (const id of ids) seat.gifs[id] = found[id] ?? null
    await update($, gifs, n => n + 1)
  }
}

// Fills the GIF picker: what GIPHY finds for the words, or what is popular
// there now when there are none. The lobby asks GIPHY; this never does.
async function findGifs($: EngineInterface, seat: Seat, raw: string) {
  const q = raw.trim()
  seat.gifQuery = q
  seat.gifState = 'busy'
  await update($, gifs, n => n + 1)
  try {
    const got = (await post($, seat, '/gifs', { q }, 30_000)).gifs
    const found = Array.isArray(got) ? got : []
    for (const one of found) seat.gifs[one.id] = { w: one.w, h: one.h, data: one.data }
    seat.gifHits = found.map(one => one.id)
    seat.gifState = found.length === 0 ? 'none' : ''
  } catch (error) {
    const why = String(error)
    seat.gifHits = []
    seat.gifState = why.includes('503') ? 'off' : why.includes('429') ? 'wait' : 'failed'
  }
  await update($, gifs, n => n + 1)
}

// Opens or closes the GIF picker; opened empty, it shows what is popular.
async function toggleGifs($: EngineInterface, seat: Seat) {
  const isOpen = !(await read($, gifing))
  await update($, gifing, () => isOpen)
  if (!isOpen) return
  await update($, picking, () => false)
  if (seat.gifHits.length === 0) await findGifs($, seat, seat.gifQuery)
}

// Whether version `a` is newer than version `b`, part by part.
const isNewer = (a: string, b: string) => {
  const [x, y] = [a, b].map(one => one.split('.').map(part => Number.parseInt(part, 10) || 0))
  for (let i = 0; i < 3; i += 1) {
    if ((x?.[i] ?? 0) !== (y?.[i] ?? 0)) return (x?.[i] ?? 0) > (y?.[i] ?? 0)
  }

  return false
}

// What Claude Code's plugin commands answer with --json, as far as is read.
type PluginRow = { id?: string; scope?: string; installPath?: string }
type UpdateAnswer = { outcome?: string; updateOutcome?: string; newVersion?: string }

// Updates this plugin with Claude Code's own commands, only ever because the
// person asked (the button or /chat update): its marketplace is refreshed
// first, without which the update sees nothing new, then the plugin. Every
// argument is fixed or comes from Claude Code's own list, never from the
// lobby. Answers what to tell the person.
async function updateSelf($: EngineInterface): Promise<string> {
  if (await read($, updating)) return 'An update is already running.'
  await update($, updating, () => true)
  const claude = (await $.env.get('CLAUDE_CODE_EXECPATH').catch(() => undefined)) || 'claude'
  const ask = async (args: string[]) => {
    const { stdout } = await $.process.run([claude, 'plugin', ...args], { timeoutMs: 180_000 })

    return stdout.trim()
  }
  const lastLine = (text: string) => JSON.parse(text.split('\n').at(-1) ?? '{}') as UpdateAnswer
  try {
    const rows = (JSON.parse(await ask(['list', '--json'])) as PluginRow[]).filter(
      one => /^[\w.-]+@[\w.-]+$/.test(one.id ?? '') && one.id?.startsWith(`${$.plugin.name}@`),
    )
    const plain = (path: string) => path.replace(/\\/g, '/').toLowerCase()
    const mine = rows.find(one => plain(one.installPath ?? '') === plain($.plugin.root)) ?? rows[0]
    if (mine?.id === undefined) {
      return 'This copy was not installed from a marketplace, so there is nothing to update.'
    }
    const scope = ['user', 'project', 'local'].includes(mine.scope ?? '') ? ['--scope', String(mine.scope)] : []
    const refreshed = lastLine(await ask(['marketplace', 'update', mine.id.slice($.plugin.name.length + 1), '--json']))
    if (refreshed.outcome !== 'ok') throw new Error('the marketplace was not refreshed')
    const done = lastLine(await ask(['update', mine.id, ...scope, '--json']))
    if (done.outcome !== 'ok') throw new Error('the plugin was not updated')
    if (done.updateOutcome !== 'updated') return 'You already have the latest version.'
    // Loaded into this session once it is idle; a session that cannot takes
    // it up the next time it starts.
    $.clock.after(1_500, () => {
      void $.command.run({ command: 'reload-plugins' }).catch(() => {
        $.ui.toast('vibechat: type /reload-plugins to start using the new version')
      })
    })

    return `Updated to version ${String(done.newVersion)}. It loads in a moment; if not, type /reload-plugins.`
  } catch {
    return `That did not work from here. In a terminal run: ${updateLine($)}`
  } finally {
    await update($, updating, () => false)
  }
}

// The same by hand, in any shell: the marketplace first, then the plugin.
const updateLine = ($: EngineInterface) =>
  `claude plugin marketplace update chat; claude plugin update ${$.plugin.name}@chat`

// Puts the "update available" notice away until a version after this one.
async function skipUpdate($: EngineInterface, version: string) {
  await $.store.set('updateSkip', version)
  await update($, updateSkip, () => version)
  await update($, updateHelp, () => false)
}

// The owner or a moderator shuts someone out of the lobby, or lets them
// back in.
async function setBan($: EngineInterface, seat: Seat, id: string, isOff: boolean) {
  await update($, banAsk, () => '')
  try {
    const out = (await post($, seat, '/ban', { id, off: isOff }, 10_000)).bans
    if (out !== undefined) await update($, banned, () => out)
    $.ui.toast(
      isOff
        ? 'They can come back to the lobby.'
        : 'They are out of the lobby, and what they said there is deleted.',
    )
    if (!isOff && seat.room.startsWith(WHO)) {
      await openRoom($, seat, isChat(seat.backTo) ? seat.backTo : '')
    }
  } catch {
    $.ui.toast('vibechat: that did not work. Only the owner and moderators can ban, and only the owner a moderator.')
  }
}

// The owner makes someone a moderator, or takes that back.
async function setMod($: EngineInterface, seat: Seat, id: string, isOff: boolean) {
  try {
    const crew = (await post($, seat, '/mod', { id, off: isOff }, 10_000)).staff
    if (crew !== undefined) await update($, staff, () => crew)
    $.ui.toast(
      isOff
        ? 'They are no longer a moderator.'
        : 'They are a moderator now: they can delete any message in the lobby.',
    )
  } catch {
    $.ui.toast('vibechat: only whoever runs the lobby appoints moderators')
  }
}

// Fetches the pictures the panel does not hold yet: of the people here whose
// picture is new or changed, and of whoever wrote the messages it holds.
async function fetchFaces($: EngineInterface, seat: Seat, here: readonly Person[]) {
  const wanted = new Set<string>()
  let hasChanged = false
  for (const person of here) {
    const held = seat.avatars[person.id]
    const version = person.av ?? 0
    if (version === 0) {
      if (held !== null) {
        hasChanged = hasChanged || held !== undefined
        seat.avatars[person.id] = null
      }
    } else if (held === undefined || held === null || held.v !== version) {
      wanted.add(person.id)
    }
  }
  for (const line of await read($, lines)) {
    if (line.kind === 'say' && seat.avatars[line.from] === undefined) wanted.add(line.from)
  }
  if (wanted.size > 0) {
    const ids = [...wanted].slice(0, 40)
    const got = (await post($, seat, '/avatars', { ids }, 15_000)).avatars ?? {}
    for (const id of ids) seat.avatars[id] = got[id] ?? null
    hasChanged = true
  }
  if (hasChanged) await update($, faces, n => n + 1)
}

// What asks the person for a picture file on Windows: the system's own
// "open file" dialog, kept in front, which prints the file chosen.
const PICK_ON_WINDOWS = [
  '[Console]::OutputEncoding = [Text.Encoding]::UTF8',
  'Add-Type -AssemblyName System.Windows.Forms',
  '$owner = New-Object System.Windows.Forms.Form',
  '$owner.TopMost = $true',
  '$owner.ShowInTaskbar = $false',
  '$owner.Opacity = 0',
  '$owner.Show()',
  '$dialog = New-Object System.Windows.Forms.OpenFileDialog',
  "$dialog.Title = 'Choose your vibechat picture'",
  "$dialog.Filter = 'Pictures|*.png;*.jpg;*.jpeg;*.gif;*.webp;*.bmp'",
  'if ($dialog.ShowDialog($owner) -eq [System.Windows.Forms.DialogResult]::OK) { [Console]::Out.Write($dialog.FileName) }',
  '$owner.Close()',
].join('; ')

// Opens the system's file chooser and answers the picture picked: an empty
// path when the person closed it without picking, undefined where this
// system has no chooser the mod knows how to open.
async function chooseFile($: EngineInterface) {
  const exists = (path: string) =>
    $.fs.stat(path).then(
      () => true,
      () => false,
    )
  const ask =
    (await $.env.get('OS')) === 'Windows_NT'
      ? ['powershell.exe', '-NoProfile', '-STA', '-Command', PICK_ON_WINDOWS]
      : (await exists('/usr/bin/osascript'))
        ? [
            '/usr/bin/osascript',
            '-e',
            'POSIX path of (choose file with prompt "Choose your vibechat picture" of type {"public.image"})',
          ]
        : (await exists('/usr/bin/zenity'))
          ? [
              '/usr/bin/zenity',
              '--file-selection',
              '--title=Choose your vibechat picture',
              '--file-filter=Pictures | *.png *.jpg *.jpeg *.gif *.webp *.bmp',
            ]
          : (await exists('/usr/bin/kdialog'))
            ? ['/usr/bin/kdialog', '--getopenfilename', '.', 'Pictures (*.png *.jpg *.jpeg *.gif *.webp *.bmp)']
            : undefined
  if (ask === undefined) return undefined
  // The person may take their time: the chooser stays up to five minutes.
  const answer = await $.process.run(ask, { timeoutMs: 300_000 }).catch(() => undefined)

  return (answer?.stdout ?? '').trim()
}

// The panel's "Choose a picture": the system's file chooser, then the
// picture picked becomes this person's, for everyone to see.
async function pickAvatar($: EngineInterface, seat: Seat) {
  const path = await chooseFile($)
  if (path === undefined) {
    $.ui.toast('vibechat: no file chooser here. Type /chat avatar and the path to your picture.')

    return
  }
  if (path !== '') await setAvatarFile($, seat, path)
}

// A file's address as a browser takes it.
const fileUrl = (path: string) =>
  `file://${path.startsWith('/') ? '' : '/'}${encodeURI(path.replace(/\\/g, '/')).replace(/#/g, '%23').replace(/\?/g, '%3F')}`

// Makes a picture file on this computer the person's picture. It is shrunk
// to a small square first, by the browser on this computer with no window,
// and only that small copy is sent.
async function setAvatarFile($: EngineInterface, seat: Seat, raw: string) {
  const path = raw.trim().replace(/^["']|["']$/g, '')
  if (path === '') return
  if ((await $.fs.stat(path).catch(() => undefined)) === undefined) {
    $.ui.toast('vibechat: there is no file at that path')

    return
  }
  if (!/\.(png|jpe?g|gif|webp|bmp)$/i.test(path)) {
    $.ui.toast('vibechat: use a PNG, JPEG, GIF or WebP picture')

    return
  }
  const browser = await findBrowser($)
  if (browser === undefined) {
    $.ui.toast('vibechat: setting a picture needs Google Chrome or Microsoft Edge on this computer')

    return
  }
  const temp = ((await $.env.get('TEMP')) ?? (await $.env.get('TMPDIR')) ?? '/tmp').replace(/\\/g, '/')
  const page = `${temp}/vibechat-avatar.html`
  const shot = `${temp}/vibechat-avatar.png`
  try {
    await $.fs.write(
      page,
      `<!doctype html><meta charset="utf-8"><style>html,body{margin:0;width:96px;height:96px;overflow:hidden;background:#fff}img{width:96px;height:96px;object-fit:cover;display:block}</style><img src="${fileUrl(path)}">`,
    )
    await $.process.run(
      [
        browser,
        '--headless=new',
        '--no-first-run',
        '--no-default-browser-check',
        '--disable-extensions',
        '--hide-scrollbars',
        '--force-device-scale-factor=1',
        '--window-size=96,96',
        `--user-data-dir=${temp}/vibechat-avatar-profile`,
        `--screenshot=${shot}`,
        fileUrl(page),
      ],
      { timeoutMs: 30_000 },
    )
    const { base64 } = await $.fs.read(shot, { as: 'bytes' })
    await post($, seat, '/avatar', { png: base64 }, 15_000)
    $.ui.toast('Your picture is set.')
  } catch {
    $.ui.toast('vibechat: that picture could not be used')
  }
  await $.fs.remove(page).catch(() => {})
  await $.fs.remove(shot).catch(() => {})
}

// Uses the picture of the GitHub account on this person's profile; the
// lobby fetches it, so nothing here calls out.
async function setAvatarGithub($: EngineInterface, seat: Seat) {
  try {
    await post($, seat, '/avatar', { github: true }, 20_000)
    $.ui.toast('Your GitHub picture is set.')
  } catch (error) {
    $.ui.toast(
      statusIn(error) === 400
        ? 'vibechat: put your GitHub username on your profile first'
        : 'vibechat: no picture could be had from that GitHub account',
    )
  }
}

async function clearAvatar($: EngineInterface, seat: Seat) {
  await post($, seat, '/avatar', {}, 15_000).catch(() => {})
  $.ui.toast('Your picture is removed.')
}

// A Chromium browser on this computer, to run the call in: Chrome or Edge,
// wherever this system keeps them.
async function findBrowser($: EngineInterface) {
  const programs = await $.env.get('ProgramFiles')
  const programs86 = await $.env.get('ProgramFiles(x86)')
  const local = await $.env.get('LOCALAPPDATA')
  const places = [
    ...[programs, programs86, local].flatMap(root =>
      root === undefined
        ? []
        : [
            `${root}\\Google\\Chrome\\Application\\chrome.exe`,
            `${root}\\Microsoft\\Edge\\Application\\msedge.exe`,
          ],
    ),
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/usr/bin/microsoft-edge',
    '/snap/bin/chromium',
  ]
  for (const place of places) {
    const found = await $.fs.stat(place).catch(() => undefined)
    if (found !== undefined) return place
  }

  return undefined
}

// Joins a conversation's call. The first time, the panel asks first, since
// it turns on the microphone.
async function startVoice($: EngineInterface, seat: Seat, key: string, title: string) {
  if (seat.name === '') return
  seat.voiceTitle = title
  if ((await $.store.get('voiceOk')) !== true) {
    await update($, voiceAsk, () => key)

    return
  }
  await launchVoice($, seat, key, title)
}

// Starts the voice engine for a call: a browser with no window, which holds
// the microphone and the connections to the others. It is tied to this panel
// by a ticket, so the panel can show the call and mute or leave it.
async function launchVoice($: EngineInterface, seat: Seat, key: string, title: string) {
  await update($, voiceAsk, () => '')
  await $.store.set('voiceOk', true)
  await stopVoice($, seat)
  const browser = await findBrowser($)
  if (browser === undefined) {
    $.ui.toast('vibechat: voice needs Google Chrome or Microsoft Edge installed on this computer')

    return
  }
  const temp = (await $.env.get('TEMP')) ?? (await $.env.get('TMPDIR')) ?? '/tmp'
  const page = `${seat.server}/voice#room=${encodeURIComponent(key)}&title=${encodeURIComponent(title)}&name=${encodeURIComponent(seat.name)}&ticket=${seat.ticket}&auto=1`
  try {
    const { token } = await $.process.open({
      argv: [browser, ...VOICE_FLAGS, `--user-data-dir=${temp}/vibechat-voice`, page],
    })
    seat.child = token
    await update($, calling, () => key)
    // A call that has not come up by now is not going to.
    $.clock.after(25_000, () => void giveUpVoice($, seat, key))
  } catch {
    $.ui.toast('vibechat: voice could not start on this computer')
  }
}

async function giveUpVoice($: EngineInterface, seat: Seat, key: string) {
  if ((await read($, calling)) !== key) return
  await stopVoice($, seat)
  $.ui.toast('vibechat: voice did not connect. Check that a microphone is plugged in.')
}

// Ends the voice engine, and with it this person's part in the call.
async function stopVoice($: EngineInterface, seat: Seat) {
  const child = seat.child
  seat.child = undefined
  await update($, calling, () => '')
  if (child !== undefined) await $.process.close({ token: child }).catch(() => {})
}

async function leaveVoice($: EngineInterface, seat: Seat) {
  // Told to leave first, so the others see it at once; then ended for sure.
  await post($, seat, '/voice/control', { ticket: seat.ticket, action: 'leave' }, 5_000).catch(() => {})
  await stopVoice($, seat)
  await update($, call, () => ({ room: '', isMuted: false }))
}

async function voiceControl($: EngineInterface, seat: Seat, action: 'mute' | 'unmute') {
  try {
    await post($, seat, '/voice/control', { ticket: seat.ticket, action }, 5_000)
    await update($, call, held => ({ ...held, isMuted: action === 'mute' }))
  } catch {
    $.ui.toast('vibechat: the call is not connected any more')
    await update($, call, () => ({ room: '', isMuted: false }))
  }
}

// Says, in one line, what arrived while Claude was working.
async function tellHeld($: EngineInterface, seat: Seat) {
  const { count, calls } = seat.held
  seat.held = { count: 0, calls: 0 }
  if (count === 0 || seat.alerts === 'off') return
  if (seat.alerts === 'mentions' && calls === 0) return
  $.ui.toast(
    `While Claude worked: ${plural(count, 'new message')} in vibechat${calls > 0 ? `, ${calls} for you` : ''}`,
  )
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

  return true
}

const HELP = [
  '/chat <message>: say it in the lobby',
  '/chat dm <who> [message]: open a private chat',
  '/chat room <name>: make a private room and get its invite code',
  '/chat join <code>: join a private room',
  '/chat invite: show the invite for the room on show',
  '/chat leave: leave the room on show',
  '/chat close: close the private chat on show',
  '/chat clear: empty the conversation on show, for you only',
  `/chat sticker <name>: send an animated sticker (${STICKER_NAMES.join(', ')})`,
  '/chat meme <top> | <bottom>: send a caption card',
  '/chat name <new name>: change your name',
  '/chat profile: open your profile, to change your name, picture and what you share',
  '/chat status free|busy|away|clear: say how you are',
  '/chat alerts all|mentions|off: choose what alerts you',
  '/chat quiet on|off: hold alerts while Claude is working (on by default)',
  '/chat sound on|off: a sound when a message comes in (on by default)',
  '/chat filter on|off: hide bad words in what you read (on by default)',
  '/chat links on|off: show the links in messages (hidden by default)',
  '/chat dms on|off: take private messages, or turn them off',
  '/chat update: get the newest version of this plugin',
  '/chat settings: open the settings',
  '/chat voice: join the voice call of the conversation on show; /chat voice leave, mute, unmute',
  '/chat poll <question> | <choice> | <choice>: ask a poll',
  '/chat code [caption]: send the text you selected as code',
  '/chat me <does something>: say what you are doing',
  '/chat find <words>: search the conversation on show; /chat find alone clears',
  '/chat topic <text>: set the topic of the room on show',
  '/chat github <username>, /chat website <address>, /chat about <text>: fill in your profile',
  '/chat avatar <path to a picture>: use your own picture; /chat avatar github or clear',
  '/chat theme auto|light|dark: set the chat colours if they do not match your app',
].join('\n')

// Answers the panel's command, under either of its names.
async function runCommand($: EngineInterface, seat: Seat, line: string): Promise<{ text: string }> {
  await $.ui.open({ id: PANE, title: TITLE, columns: WIDTH })
  const args = line.trim()
  if (/^help$/i.test(args)) return { text: HELP }
  const finding = /^find(?:\s+(.*))?$/i.exec(args)
  if (finding !== null) {
    const words = (finding[1] ?? '').trim()
    await update($, query, () => words)

    return { text: words === '' ? 'Search cleared.' : `Showing messages with "${words}" in the conversation on show.` }
  }
  const quiet = /^quiet(?:\s+(on|off))?$/i.exec(args)
  if (quiet !== null) {
    await setPref($, seat, 'quiet', quiet[1] === undefined ? !seat.isQuiet : quiet[1].toLowerCase() === 'on')

    return {
      text: seat.isQuiet
        ? 'Alerts are held while Claude is working and summed up after.'
        : 'Alerts show as they arrive, also while Claude is working.',
    }
  }
  // Voice starts and stops from here too, for the conversation on show.
  const talk = /^voice(?:\s+(join|leave|mute|unmute))?$/i.exec(args)
  if (talk !== null) {
    const wanted = talk[1]?.toLowerCase() ?? 'join'
    if (wanted === 'leave') {
      await leaveVoice($, seat)

      return { text: 'You left voice.' }
    }
    if (wanted === 'mute' || wanted === 'unmute') {
      await voiceControl($, seat, wanted)

      return { text: wanted === 'mute' ? 'Muted.' : 'Unmuted.' }
    }
    const info = (await read($, rooms)).find(one => roomId(one.code) === seat.room)
    await startVoice($, seat, info === undefined ? 'lobby' : info.code, info?.title ?? 'lobby')

    return { text: 'Voice: see the chat panel.' }
  }
  const picture = /^avatar(?:\s+(.*))?$/i.exec(args)
  if (picture !== null) {
    const what = (picture[1] ?? '').trim()
    if (what === '') return { text: 'Like this: /chat avatar C:\\pictures\\me.png, /chat avatar github, or /chat avatar clear' }
    if (/^clear$/i.test(what)) await clearAvatar($, seat)
    else if (/^github$/i.test(what)) await setAvatarGithub($, seat)
    else await setAvatarFile($, seat, what)

    return { text: 'See the chat panel.' }
  }
  const sharing = /^(github|website|about)(?:\s+(.*))?$/i.exec(args)
  if (sharing !== null) {
    const field = sharing[1]?.toLowerCase()
    const value = sharing[2] ?? ''
    seat.profile[field === 'github' ? 'github' : field === 'website' ? 'site' : 'bio'] = value
    await setProfile($, seat, false)

    return { text: 'Your profile is on the Profile tab.' }
  }
  if (/^update$/i.test(args)) return { text: await updateSelf($) }
  const taking = /^dms(?:\s+(on|off))?$/i.exec(args)
  if (taking !== null) {
    const isOn = taking[1] === undefined ? !seat.dms : taking[1].toLowerCase() === 'on'
    await setPref($, seat, 'dms', isOn)

    return {
      text: isOn
        ? 'Private messages are on.'
        : 'Private messages are off: nobody can message you privately, and you cannot message them.',
    }
  }
  const linking = /^links(?:\s+(on|off))?$/i.exec(args)
  if (linking !== null) {
    const isOn = linking[1] === undefined ? !seat.links : linking[1].toLowerCase() === 'on'
    await setPref($, seat, 'links', isOn)

    return {
      text: isOn
        ? 'Links in messages are shown. Only open ones from people you trust.'
        : 'Links in messages are hidden behind dots.',
    }
  }
  const switched = /^(sound|filter)(?:\s+(on|off))?$/i.exec(args)
  if (switched !== null) {
    const key = switched[1]?.toLowerCase() === 'sound' ? 'sound' : 'filter'
    const isOn = switched[2] === undefined ? !seat[key] : switched[2].toLowerCase() === 'on'
    await setPref($, seat, key, isOn)

    return {
      text:
        key === 'sound'
          ? isOn
            ? 'A sound plays when a message comes in.'
            : 'No sound with messages.'
          : isOn
            ? 'Bad words are hidden in what you read.'
            : 'Messages show as they were written.',
    }
  }
  if (/^settings$/i.test(args)) {
    await openRoom($, seat, SETTINGS)

    return { text: 'Settings are open in the chat panel.' }
  }
  const theme = /^theme(?:\s+(\S+))?$/i.exec(args)
  if (theme !== null) {
    const wanted = SHADES.find(one => one === theme[1]?.toLowerCase())
    if (wanted === undefined) return { text: 'Choose auto, light or dark.' }
    await chooseShade($, wanted)

    return { text: `Chat colours: ${wanted}.` }
  }
  const asked = /^(?:name|nick)(?:\s+(.*))?$/i.exec(args)
  if (asked !== null) {
    if (await rename($, seat, asked[1] ?? '')) {
      return { text: `You are ${seat.name} in the lobby.` }
    }
    await openRoom($, seat, PROFILE)

    return { text: 'Type your new name on the Profile tab.' }
  }
  if (/^profile$/i.test(args)) {
    await openRoom($, seat, PROFILE)

    return { text: 'Your profile is open in the chat panel.' }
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
  if (/^clear$/i.test(args)) {
    if (!isChat(seat.room)) return { text: 'Open the lobby or a chat first.' }
    await clearRoom($, seat)

    return { text: 'Cleared, for you only.' }
  }
  if (/^close$/i.test(args)) {
    if (seat.room === '' || isRoom(seat.room) || !isChat(seat.room)) {
      return { text: 'No private chat is on show.' }
    }
    await closeRoom($, seat, seat.room)

    return { text: 'Closed. It comes back when they write again.' }
  }
  if (args !== '' && seat.name === '') {
    return { text: 'Choose a name in the chat panel first.' }
  }
  const making = /^room(?:\s+(.*))?$/i.exec(args)
  if (making !== null) {
    const made = await createRoom($, seat, making[1] ?? '')
    if (made === undefined) {
      await openRoom($, seat, ROOMS)

      return { text: 'Name the room: /chat room <name>, or use the Rooms tab.' }
    }

    return { text: `Room "${made.title}" is open. Send this to who you want in it:\n${inviteOf(made)}` }
  }
  const joining = /^join(?:\s+(.*))?$/i.exec(args)
  if (joining !== null) {
    const joined = await joinRoom($, seat, joining[1] ?? '')

    return {
      text: joined === undefined ? 'No room was joined. Check the code.' : `You are in "${joined.title}".`,
    }
  }
  if (/^invite$/i.test(args) || /^leave$/i.test(args)) {
    const info = (await read($, rooms)).find(one => roomId(one.code) === seat.room)
    if (info === undefined) return { text: 'Open one of your private rooms first.' }
    if (/^invite$/i.test(args)) return { text: inviteOf(info) }
    await leaveRoom($, seat, info.code)

    return { text: `You left "${info.title}".` }
  }
  const topic = /^topic(?:\s+(.*))?$/i.exec(args)
  if (topic !== null) {
    const info = (await read($, rooms)).find(one => roomId(one.code) === seat.room)
    if (info === undefined) return { text: 'Open one of your private rooms first.' }
    await setTopic($, seat, info.code, topic[1] ?? '')

    return { text: (topic[1] ?? '').trim() === '' ? 'Topic cleared.' : 'Topic set.' }
  }
  // An action, a poll and a snippet of code go to the conversation on show.
  const action = /^me\s+(.+)$/i.exec(args)
  if (action !== null) {
    if (!isChat(seat.room)) await openRoom($, seat, '')
    await say($, seat, `/me ${action[1] ?? ''}`)

    return { text: 'Sent.' }
  }
  const asking = /^poll(?:\s+(.*))?$/i.exec(args)
  if (asking !== null) {
    const typed = `:poll: ${asking[1] ?? ''}`
    if (pollOf(typed) === undefined) return { text: 'Like this: /chat poll Tabs or spaces? | Tabs | Spaces' }
    if (!isChat(seat.room)) await openRoom($, seat, '')
    await say($, seat, typed)

    return { text: 'Poll sent.' }
  }
  const code = /^code(?:\s+(.*))?$/i.exec(args)
  if (code !== null) {
    const selected = await $.ui.selection()
    if (selected === undefined || selected.text.trim() === '') {
      return { text: 'Select some text in the conversation first, then run /chat code.' }
    }
    if (!isChat(seat.room)) await openRoom($, seat, '')
    const caption = (code[1] ?? '').trim()
    await say($, seat, `${caption === '' ? '' : `${caption}\n`}\`\`\`\n${selected.text.slice(0, 1500)}\n\`\`\``)

    return { text: 'Sent what you selected as code.' }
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
}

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
    typed: '',
    editing: 0,
    profile: {},
    profileTurn: 0,
    drafts: {},
    replying: 0,
    isBusy: false,
    isQuiet: true,
    held: { count: 0, calls: 0 },
    ticket: '',
    avatars: {},
    child: undefined,
    voiceTitle: 'lobby',
    sound: true,
    filter: true,
    links: false,
    dms: true,
    backTo: '',
    gifs: {},
    gifHits: [],
    gifQuery: '',
    gifState: '',
    isWindows: false,
    rang: {},
    isOut: false,
    version: '',
  }

  // While Claude is working nothing interrupts; what came in is told once
  // the work is done.
  on('session.state', async ($, e, next) => {
    const wasBusy = seat.isBusy
    seat.isBusy = e.status === 'busy'
    if (wasBusy && !seat.isBusy) await tellHeld($, seat)

    return next(e)
  })

  on('session.end', async ($, e, next) => {
    // The call ends with the session: nothing keeps the microphone after it.
    await stopVoice($, seat)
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
    await update($, gifing, () => false)
    await update($, draft, () => '')
    await update($, picked, () => 0)
    await update($, editing, () => 0)
    await update($, replying, () => 0)
    await update($, query, () => '')
    await update($, showMembers, () => false)
    await update($, voices, () => [])
    seat.ticket = String((await $.store.get('voiceTicket')) ?? '')
    if (seat.ticket.length < 16) {
      seat.ticket = hex(32)
      await $.store.set('voiceTicket', seat.ticket)
    }
    await update($, call, () => ({ room: '', isMuted: false }))
    await update($, calling, () => '')
    await update($, voiceAsk, () => '')
    const hushed = await $.store.get('muted')
    await update($, muted, () =>
      Array.isArray(hushed) ? hushed.filter((one): one is string => typeof one === 'string') : [],
    )
    const knowsTips = (await $.store.get('tips')) === true
    await update($, tipsSeen, () => knowsTips)
    seat.isQuiet = (await $.store.get('quiet')) !== false
    seat.isWindows = (await $.env.get('OS').catch(() => undefined)) === 'Windows_NT'
    // This copy's own version, to tell when a newer one is out.
    seat.version = await $.fs
      .read(`${$.plugin.root}/.claude-plugin/plugin.json`)
      .then(text => String((JSON.parse(String(text)) as { version?: unknown }).version ?? ''))
      .catch(() => '')
    await update($, updateSkip, () => String(''))
    const skipped = await $.store.get('updateSkip')
    if (typeof skipped === 'string') await update($, updateSkip, () => skipped)
    seat.sound = (await $.store.get('sound')) !== false
    seat.filter = (await $.store.get('filter')) !== false
    seat.links = (await $.store.get('links')) === true
    seat.dms = (await $.store.get('dms')) !== false
    await update($, prefs, () => ({
      sound: seat.sound,
      filter: seat.filter,
      quiet: seat.isQuiet,
      links: seat.links,
      dms: seat.dms,
    }))
    const look = asShade(await $.store.get('shade'))
    await update($, shade, () => look)
    const kept = asCleared(await $.store.get('cleared'))
    await update($, cleared, () => kept)
    const put = Number((await $.store.get('hiddenDay')) ?? 0) || 0
    await update($, hiddenDay, () => put)

    // /chat, with /chat as its other name; where something else already
    // holds /chat, /chat alone.
    const about = {
      description:
        'Open the dev chat lobby. "/chat hello" says hello; "/chat room team" makes a private room; "/chat help" lists the rest.',
      argumentHint: '[message | room <name> | join <code> | dm <who> [message] | help]',
    }
    await $.command
      .register({ name: 'chat', aliases: ['vibechat'], ...about })
      .catch(() => $.command.register({ name: 'vibechat', ...about }))
    void $.ui.open({ id: PANE, title: TITLE, columns: WIDTH })
    $.clock.after(50, () => void listen($, seat))

    return next(e)
  })

  on('command.run', { command: 'chat' }, async ($, e) => runCommand($, seat, e.args))
  on('command.run', { command: 'vibechat' }, async ($, e) => runCommand($, seat, e.args))

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const kit = $.ui.resolve(e)
    const { Box, Text, Input, Button, Link } = kit
    // Where the surface draws SVG the panel wears its own look; a terminal
    // draws none and gets plain text.
    const Svg = e.surface !== 'terminal' && 'Svg' in kit ? kit.Svg : undefined
    const all = await read($, lines)
    const here = await read($, people)
    const state = await read($, status)
    const mine = await read($, me)
    const count = await read($, sent)
    const alerting = await read($, alerts)
    const current = await read($, room)
    const missed = await read($, unread)
    const feeling = await read($, mood)
    const writing = await read($, typing)
    const hidden = await read($, closed)
    const scrolled = await read($, back)
    const fresh = await read($, mark)
    const isPicking = await read($, picking)
    const wiped = await read($, cleared)
    const myRooms = await read($, rooms)
    const lively = await read($, stats)
    const putAway = await read($, hiddenDay)
    const held = await read($, draft)
    const chosen = await read($, picked)
    const rewriting = await read($, editing)
    const wants = await read($, prefs)
    // Bad words hidden, where this person left the filter on.
    const tidy = (text: string) =>
      gifOf(text) !== undefined
        ? text
        : wants.links === true
          ? wants.filter
            ? clean(text)
            : text
          : maskLinks(wants.filter ? clean(text) : text)
    // Subscribes this drawing to people's pictures.
    await read($, faces)
    const faceOf = (id: string | undefined) => (id === undefined ? undefined : seat.avatars[id]?.data)
    // Subscribes this drawing to the GIFs the module holds.
    await read($, gifs)
    const isGifing = await read($, gifing)
    const crew = await read($, staff)
    const outList = await read($, banned)
    const banning = await read($, banAsk)
    // A newer version is out, and this person has not put the notice away.
    const newest = await read($, latest)
    const hasUpdate =
      seat.version !== '' && newest !== '' && isNewer(newest, seat.version) && (await read($, updateSkip)) !== newest
    const showsSteps = await read($, updateHelp)
    const isUpdating = await read($, updating)
    const isOwner = crew.owner !== '' && crew.owner === seat.pid
    const isStaff = isOwner || crew.mods.includes(seat.pid)
    const roleOf = (id: string) =>
      id !== '' && id === crew.owner ? 'OWNER' : crew.mods.includes(id) ? 'MOD' : undefined
    const calls = await read($, voices)
    const myCall = await read($, call)
    const dialing = await read($, calling)
    const asking = await read($, voiceAsk)
    const voiceTitle = seat.voiceTitle
    const silenced = await read($, muted)
    const finding = await read($, query)
    const answering = await read($, replying)
    const knowsTips = await read($, tipsSeen)
    const listing = await read($, showMembers)
    const ended = await read($, exhausted)
    // Every drawing below takes the look this person chose.
    setShade(await read($, shade))

    const dot: ThemeKey =
      state === 'online' ? 'success' : state === 'offline' ? 'error' : 'warning'
    const standing =
      mine === ''
        ? 'not joined yet'
        : state === 'online'
          ? `${here.length} online`
          : state === 'offline'
            ? 'offline, retrying'
            : 'connecting'
    const detail =
      lively.today > 0 || lively.visitors > 1
        ? `${plural(lively.today, 'message')} today ${SEP} ${plural(lively.visitors, 'person', 'people')} stopped by`
        : 'Developers chatting while they build'

    if (e.props.placement === 'widget') {
      const last = all
        .filter(line => line.kind === 'say' && line.to === undefined && line.room === undefined)
        .at(-1)
      const waiting = Object.values(missed).reduce((sum, n) => sum + n, 0)

      return (
        <Box flexDirection="column">
          <Text weight="semibold">
            <Text color={dot}>{DOT}</Text> lobby {SEP} {standing}
            {waiting > 0 && <Text color="error"> {SEP} {waiting} new</Text>}
          </Text>
          {last !== undefined && (
            <Text dimColor wrap="truncate-end">
              {last.name}: {plainOf(tidy(last.text))}
            </Text>
          )}
        </Box>
      )
    }

    const width = Math.max(240, Math.floor(e.props.bodyColumns * CELL_WIDE))
    const top = Svg === undefined ? undefined : banner(width, state, standing, detail)
    const title =
      Svg === undefined || top === undefined ? (
        <Box flexDirection="column">
          <Box flexDirection="row" justifyContent="space-between">
            <Text weight="bold">
              <Text color={dot}>{DOT}</Text> vibechat
            </Text>
            <Text dimColor>{standing}</Text>
          </Box>
          <Text dimColor size="footnote" wrap="truncate-end">
            {detail}
          </Text>
        </Box>
      ) : (
        <Svg source={top.svg} alt={`vibechat, ${standing}. ${detail}`} width={top.width} height={top.height} />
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
            borderColor="#5865f2"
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
      <Text inverse weight="bold" color={isMine ? 'suggestion' : inkOf(name)}>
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
    const isDm = current !== '' && isChat(current) && !isRoom(current)
    if (isDm && !threads.has(current)) threads.set(current, 'someone')
    const peerName = threads.get(current) ?? ''
    const peer = here.find(person => person.id === current)
    const others = here.filter(person => person.id !== seat.pid)
    const myself = here.find(person => person.id === seat.pid)
    const info = myRooms.find(one => roomId(one.code) === current)

    // Every button in the panel. Where the surface draws SVG it wears the
    // panel's own face (a pill with an icon); elsewhere it is the surface's
    // plain button with the same words.
    const tap = (
      key: string,
      label: string,
      onPress: (press: UiPressArgument) => Promise<unknown>,
      look: ChipLook = {},
      face = label,
    ) => {
      if (Svg === undefined) {
        const words = look.badge !== undefined && look.badge > 0 ? `${label} (${look.badge})` : label

        return (
          <Button key={key} variant={look.tone === 'active' ? 'primary' : 'secondary'} onPress={onPress}>
            {words}
          </Button>
        )
      }
      const drawn = chip(face, look)

      return (
        <Button key={key} plain label={label} onPress={onPress}>
          <Svg source={drawn.svg} alt={label} width={drawn.width} height={drawn.height} />
        </Button>
      )
    }

    // Whose profile is on show, when it is someone else's.
    const whoId = current.startsWith(WHO) ? current.slice(WHO.length) : ''
    const whoPerson = here.find(person => person.id === whoId)
    const whoName =
      whoPerson?.name ?? [...all].reverse().find(line => line.from === whoId)?.name ?? 'someone'

    // The tabs in order. A private chat with something unread flashes until
    // it is opened; Settings is a small icon at the end.
    const tabList: { id: string; label: string; face?: string; look: ChipLook; isThread?: boolean }[] = [
      { id: '', label: 'lobby', look: { icon: 'hash' } },
      ...myRooms.map(one => ({ id: roomId(one.code), label: one.title, look: { icon: 'lock' } as ChipLook })),
      ...[...threads]
        .filter(([id]) => id === current || !hidden.includes(id) || (missed[id] ?? 0) > 0)
        .map(([id, name]) => ({
          id,
          label: name,
          isThread: true,
          look: { person: name, flash: id !== current && (missed[id] ?? 0) > 0 } as ChipLook,
        })),
      { id: PEOPLE, label: `People ${here.length}`, look: { icon: 'people' } },
      { id: ROOMS, label: 'Room', look: { icon: 'plus' } },
      { id: PROFILE, label: 'Profile', look: { person: mine } },
      ...(whoId === '' ? [] : [{ id: current, label: whoName, look: { person: whoName } as ChipLook }]),
      { id: SETTINGS, label: 'Settings', face: '', look: { icon: 'gear' } },
    ].map(one => ({
      ...one,
      look: {
        ...one.look,
        tone: one.id === current ? 'active' : 'plain',
        badge: missed[keyOf(one.id)] ?? 0,
      } as ChipLook,
    }))
    // How many rows the tabs wrap onto, for fitting what is under them.
    let tabRows = 1
    let across = 0
    for (const one of tabList) {
      const wide =
        chip(one.face ?? one.label, one.look).width +
        (one.isThread === true ? chip('', { icon: 'x', tone: 'quiet' }).width : 0)
      if (across > 0 && across + 8 + wide > width) {
        tabRows += 1
        across = wide
      } else {
        across += (across > 0 ? 8 : 0) + wide
      }
    }

    const tabs = (
      <Box flexDirection="row" flexWrap="wrap" columnGap={1} marginTop="sm">
        {tabList.map(one => {
          const tab = tap(`room:${keyOf(one.id)}`, one.label, () => openRoom($, seat, one.id), one.look, one.face ?? one.label)
          // A private chat closes from its own tab: the x right after it.
          if (one.isThread !== true || Svg === undefined) return tab

          return (
            <Box flexDirection="row" alignItems="center">
              {tab}
              {tap(
                `shut:${keyOf(one.id)}`,
                `Close the chat with ${one.label}`,
                () => closeRoom($, seat, one.id),
                { icon: 'x', tone: 'quiet' },
                '',
              )}
            </Box>
          )
        })}
      </Box>
    )

    // Back to the conversation that was on show before a page like this one.
    const backChip = tap(
      'back',
      'Back to the chat',
      () => openRoom($, seat, isChat(seat.backTo) ? seat.backTo : ''),
      { icon: 'chat', tone: 'accent' },
      'Back to chat',
    )

    // Copies a ready-to-paste line that gets someone else into the lobby.
    const inviteChip = tap(
      'invite-friend',
      'Invite a friend',
      async press => {
        const copied = await $.ui.copy({ text: INVITE, surface: press.surface }).catch(() => undefined)
        $.ui.toast(
          copied?.isCopied === true
            ? 'Invite copied. Paste it to a friend who uses Claude Code.'
            : `Tell a friend to run: ${INSTALL}`,
        )
      },
      { icon: 'plus', tone: 'accent' },
      'Invite',
    )

    // The call this person is in, shown wherever in the panel they are: who
    // is in it, who is speaking, and the buttons that mute and leave it.
    const voicePeople = (key: string) =>
      (
        calls.find(one => one.room === key)?.people ??
        (calls.find(one => one.room === key)?.names ?? []).map(name => ({ name, isMuted: false, isSpeaking: false }))
      ).map(one => {
        // The call knows people by name; their picture is found by it.
        const face = faceOf(here.find(person => person.name === one.name)?.id)

        return face === undefined ? one : { ...one, picture: face }
      })
    const callPeople = voicePeople(myCall.room)
    // Who is in the voice call of the conversation on show, whether or not
    // this person is in it.
    const talkers =
      current === '' || isRoom(current) ? voicePeople(isRoom(current) ? current.slice(1) : 'lobby') : []
    const callTitle =
      myCall.room === 'lobby' ? 'lobby' : (myRooms.find(one => one.code === myCall.room)?.title ?? 'a room')
    const callBar =
      myCall.room === '' ? null : (
        <Box flexDirection="column" marginTop="sm" paddingX={1} borderStyle="round" borderColor="#23a55a">
          <Box flexDirection="row" justifyContent="space-between" alignItems="center" flexWrap="wrap">
            <Text weight="semibold" size="footnote" color="#23a55a">
              Voice connected: {callTitle}
            </Text>
            <Box flexDirection="row" columnGap={1}>
              {tap(
                'voice-mute',
                myCall.isMuted ? 'Unmute your microphone' : 'Mute your microphone',
                () => voiceControl($, seat, myCall.isMuted ? 'unmute' : 'mute'),
                { icon: myCall.isMuted ? 'micOff' : 'mic', tone: myCall.isMuted ? 'danger' : 'plain' },
                myCall.isMuted ? 'Unmute' : 'Mute',
              )}
              {tap('voice-leave', 'Leave the call', () => leaveVoice($, seat), { icon: 'door', tone: 'danger' }, 'Leave')}
            </Box>
          </Box>
          {Svg === undefined ? (
            <Text size="footnote">
              {callPeople
                .map(one => `${one.name}${one.isMuted ? ' (muted)' : one.isSpeaking ? ' (speaking)' : ''}`)
                .join(', ')}
            </Text>
          ) : (
            <Svg
              source={voiceRow(width, callPeople).svg}
              alt={`In the call: ${callPeople.map(one => one.name).join(', ')}`}
              width={width}
              height={34}
            />
          )}
        </Box>
      )

    // A newer version is out: said in one line, with how to get it, and how
    // to have later ones arrive by themselves.
    const updateNote = !hasUpdate ? null : (
      <Box flexDirection="column" marginTop="sm" paddingX={1} borderStyle="round" borderColor="#5865f2">
        <Box flexDirection="row" justifyContent="space-between" alignItems="center" flexWrap="wrap">
          <Text weight="semibold" size="footnote" color="#5865f2">
            Update available: version {newest} (you have {seat.version})
          </Text>
          <Box flexDirection="row" columnGap={1}>
            {tap(
              'update-now',
              isUpdating ? 'Updating' : 'Update now',
              async () => {
                $.ui.toast(await updateSelf($))
              },
              { tone: isUpdating ? 'plain' : 'active' },
              isUpdating ? 'Updating...' : 'Update now',
            )}
            {tap(
              'update-how',
              showsSteps ? 'Hide how to get updates by themselves' : 'Get updates by themselves',
              () => update($, updateHelp, now => !now),
              { tone: showsSteps ? 'active' : 'plain' },
              'Auto-update',
            )}
            {tap('update-later', 'Hide this until the next version', () => skipUpdate($, newest), { icon: 'x', tone: 'quiet' }, 'Later')}
          </Box>
        </Box>
        {showsSteps && (
          <Box flexDirection="column">
            <Text size="footnote">
              Claude Code can fetch new versions by itself, once you allow it: in a terminal session type /plugin,
              open Marketplaces, pick this marketplace and turn on auto-update.
            </Text>
            <Box flexDirection="row">
              {tap(
                'update-copy',
                'Copy the command that updates from a shell',
                async press => {
                  const line = updateLine($)
                  const copied = await $.ui.copy({ text: line, surface: press.surface }).catch(() => undefined)
                  $.ui.toast(copied?.isCopied === true ? 'Copied. Paste it in a terminal.' : `In a terminal run: ${line}`)
                },
                { icon: 'copy' },
                'Copy shell command',
              )}
            </Box>
          </Box>
        )}
      </Box>
    )

    const nextAlerts = ALERTS[(ALERTS.indexOf(alerting) + 1) % ALERTS.length] ?? 'all'
    // What alerts this person, and who they are: pressing the name opens
    // their profile, where the name, the picture and the rest are changed.
    const mineToo = (
      <Box flexDirection="row" columnGap={1}>
        {tap(
          'alerts',
          `Alerts: ${alerting}`,
          () => setAlerts($, seat, nextAlerts),
          { icon: alerting === 'off' ? 'bellOff' : 'bell', tone: alerting === 'off' ? 'quiet' : 'plain' },
          alerting,
        )}
        {tap(
          'my-profile',
          `Edit your profile (you are ${mine})`,
          () => openRoom($, seat, PROFILE),
          { person: mine, icon: 'pencil' },
          mine,
        )}
      </Box>
    )

    const settings = (
      <Box flexDirection="row" justifyContent="space-between" flexWrap="wrap">
        <Text dimColor size="footnote" wrap="truncate-end">
          {moodOf(feeling) === undefined ? 'no status set' : `you are ${moodOf(feeling)?.label}`}
        </Text>
        {mineToo}
      </Box>
    )

    // Who is here, how they are, and a way to reach each of them.
    if (current === PEOPLE) {
      return (
        <Box flexDirection="column">
          {title}
          {tabs}
          {callBar}
          <Box flexDirection="column" marginTop={1}>
            <Box flexDirection="row" justifyContent="space-between" alignItems="center">
              <Text weight="bold">Here now</Text>
              {inviteChip}
            </Box>
            {here.map(person => {
              const isMe = person.id === seat.pid
              const how = moodOf(person.mood)

              return (
               <Box flexDirection="column" marginTop={1}>
                <Box flexDirection="row" justifyContent="space-between">
                  {Svg === undefined ? (
                    <Text>
                      {badge(person.name, isMe)}{' '}
                      <Text weight="bold" color={isMe ? 'suggestion' : inkOf(person.name)}>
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
                  ) : (
                    <Button
                      key={`face:${person.id}`}
                      plain
                      label={isMe ? 'Open your profile' : `Open the profile of ${person.name}`}
                      onPress={() => openWho($, seat, person.id)}
                    >
                      <Svg
                        source={nameplate(person.name, [isMe ? 'you' : '', roleOf(person.id) === 'OWNER' ? 'owner' : roleOf(person.id) === 'MOD' ? 'moderator' : '', how?.label ?? ''].filter(Boolean).join(` ${SEP} `), faceOf(person.id)).svg}
                        alt={person.name}
                        width={nameplate(person.name, [isMe ? 'you' : '', roleOf(person.id) === 'OWNER' ? 'owner' : roleOf(person.id) === 'MOD' ? 'moderator' : '', how?.label ?? ''].filter(Boolean).join(` ${SEP} `)).width}
                        height={32}
                      />
                    </Button>
                  )}
                  {!isMe && (
                    <Box flexDirection="row" columnGap={1}>
                      {tap(`see:${person.id}`, `Profile of ${person.name}`, () => openWho($, seat, person.id), {}, 'Profile')}
                      {/* Nothing offers a private message where either side turned them off. */}
                      {wants.dms !== false && person.noDm !== true && tap(`dm:${person.id}`, 'Message', () => openRoom($, seat, person.id), {
                        icon: 'chat',
                        tone: 'accent',
                      })}
                      {wants.dms !== false && person.noDm !== true && tap(`wave:${person.id}`, 'Wave', () => wave($, seat, person), { icon: 'hand' })}
                    </Box>
                  )}
                </Box>
                {/* What they chose to share: a line about them, their GitHub,
                    their site. */}
                {(person.bio !== undefined || person.github !== undefined || person.site !== undefined) && (
                  <Box flexDirection="row" flexWrap="wrap" columnGap={2} paddingLeft={6}>
                    {person.bio !== undefined && (
                      <Text dimColor size="footnote">
                        {tidy(person.bio)}
                      </Text>
                    )}
                    {person.github !== undefined && (
                      <Text size="footnote">
                        <Link href={`https://github.com/${person.github}`}>github.com/{person.github}</Link>
                      </Text>
                    )}
                    {person.site !== undefined && (
                      <Text size="footnote">
                        <Link href={person.site}>{hostOf(person.site)}</Link>
                      </Text>
                    )}
                  </Box>
                )}
               </Box>
              )
            })}
            {others.length === 0 && (
              <Text dimColor italic>
                Just you right now. Make a private room and invite someone.
              </Text>
            )}
          </Box>
          <Box marginTop={1} flexDirection="column">
            {settings}
          </Box>
        </Box>
      )
    }

    // This person's own profile, all of it in one place: the name, the
    // picture, how they are, and what they share. The name is saved with
    // Enter, as a change of name is told to everyone; the rest saves by
    // itself a moment after the typing stops, and an empty field takes that
    // part off. Each field has its name over it, so the fields line up.
    if (current === PROFILE) {
      const plate = nameplate(
        mine,
        [moodOf(feeling)?.label ?? '', myself?.bio ?? ''].filter(Boolean).join(` ${SEP} `) || 'this is how others see you',
        faceOf(seat.pid),
      )

      return (
        <Box flexDirection="column">
          {title}
          {tabs}
          {callBar}
          <Box flexDirection="column" marginTop={1}>
            <Text weight="bold">Your profile</Text>
            <Text dimColor size="footnote">
              What everyone in the chat sees next to your name.
            </Text>
            {Svg !== undefined && (
              <Box marginTop="sm">
                <Svg source={plate.svg} alt={mine} width={plate.width} height={32} />
              </Box>
            )}
          </Box>
          <Box flexDirection="column" marginTop={1}>
            <Text weight="semibold" size="footnote">
              Name
            </Text>
            <Input
              key="pf-name"
              placeholder="your name"
              submitLabel="save"
              value={mine}
              onSubmit={async value => {
                const before = seat.name
                if (!(await rename($, seat, value))) $.ui.toast('vibechat: type a name first')
                else if (seat.name !== before) $.ui.toast(`You are ${seat.name} now.`)
              }}
            />
            <Text dimColor size="footnote">
              Press Enter to save your new name.
            </Text>
          </Box>
          {/* A picture of their own: a file on this computer, shrunk
              before it is sent, or the one on their GitHub account. */}
          <Box flexDirection="column" marginTop={1}>
            <Text weight="semibold" size="footnote">
              Picture
            </Text>
            <Box flexDirection="row" flexWrap="wrap" columnGap={1}>
              {tap(
                'avatar-choose',
                'Choose a picture from this computer',
                () => pickAvatar($, seat),
                { icon: 'plus', tone: 'accent' },
                myself?.av === undefined ? 'Choose a picture' : 'Change picture',
              )}
              {myself?.github !== undefined &&
                tap('avatar-github', 'Use my GitHub picture', () => setAvatarGithub($, seat), { icon: 'copy' })}
              {myself?.av !== undefined &&
                tap('avatar-clear', 'Remove my picture', () => clearAvatar($, seat), { icon: 'trash', tone: 'quiet' }, 'Remove')}
            </Box>
          </Box>
          <Box flexDirection="column" marginTop={1}>
            <Text weight="semibold" size="footnote">
              How are you right now?
            </Text>
            <Box flexDirection="row" flexWrap="wrap" columnGap={1}>
              {MOODS.map(one =>
                tap(
                  `mood:${one.mood}`,
                  one.label,
                  () => setMood($, seat, feeling === one.mood ? '' : one.mood),
                  { tone: feeling === one.mood ? 'active' : 'plain' },
                ),
              )}
            </Box>
          </Box>
          {PROFILE_FIELDS.map(field => (
            <Box flexDirection="column" marginTop={1}>
              <Text weight="semibold" size="footnote">
                {field.label}
              </Text>
              <Input
                key={`pf-${field.key}`}
                placeholder={field.hint}
                submitLabel="save"
                value={seat.profile[field.key] ?? myself?.[field.key] ?? ''}
                onInput={value => {
                  void draftProfile($, seat, field.key, value)
                }}
                onSubmit={value => {
                  seat.profile[field.key] = value
                  void setProfile($, seat, false)
                }}
              />
            </Box>
          ))}
          <Box flexDirection="column" marginTop={1}>
            <Text dimColor size="footnote">
              About, GitHub and website save as you type.
            </Text>
            <Box flexDirection="row" marginTop="sm">
              {backChip}
            </Box>
          </Box>
        </Box>
      )
    }

    // Someone else's profile, on a page of its own: their picture at full
    // size, who they are, their links, and ways to reach them.
    if (whoId !== '') {
      const isHushed = silenced.includes(whoId)
      const big = Svg === undefined ? undefined : portrait(whoName, faceOf(whoId), 176)
      const how = moodOf(whoPerson?.mood)

      return (
        <Box flexDirection="column">
          {title}
          {tabs}
          {callBar}
          <Box flexDirection="column" marginTop={1}>
            {Svg !== undefined && big !== undefined && (
              <Svg source={big.svg} alt={`The picture of ${whoName}`} width={big.width} height={big.height} />
            )}
            <Box marginTop="sm">
              <Text weight="bold" size="heading" color={inkOf(whoName)}>
                {whoName}
              </Text>
            </Box>
            <Text dimColor size="footnote">
              {whoPerson === undefined ? 'not here right now' : (how?.label ?? 'here now')}
              {whoPerson?.tz !== undefined && ` ${SEP} ${timeFor(whoPerson.tz)} their time`}
            </Text>
            {roleOf(whoId) !== undefined && (
              <Text weight="semibold" size="footnote" color="#5865f2">
                {roleOf(whoId) === 'OWNER' ? 'Runs this lobby' : 'Moderator: can delete messages in the lobby'}
              </Text>
            )}
          </Box>
          {whoPerson?.bio !== undefined && (
            <Box flexDirection="column" marginTop={1}>
              <Text weight="semibold" size="footnote">
                About
              </Text>
              <Text>{tidy(whoPerson.bio)}</Text>
            </Box>
          )}
          {(whoPerson?.github !== undefined || whoPerson?.site !== undefined) && (
            <Box flexDirection="column" marginTop={1}>
              <Text weight="semibold" size="footnote">
                Links
              </Text>
              {whoPerson.github !== undefined && (
                <Text>
                  GitHub:{' '}
                  <Link href={`https://github.com/${encodeURIComponent(whoPerson.github)}`}>
                    github.com/{whoPerson.github}
                  </Link>
                </Text>
              )}
              {/* Only a web address is ever made a link, whatever the lobby sent. */}
              {whoPerson.site !== undefined && /^https?:\/\//i.test(whoPerson.site) && (
                <Text>
                  Website: <Link href={whoPerson.site}>{hostOf(whoPerson.site)}</Link>
                </Text>
              )}
            </Box>
          )}
          {whoPerson !== undefined &&
            whoPerson.bio === undefined &&
            whoPerson.github === undefined &&
            whoPerson.site === undefined && (
              <Box marginTop={1}>
                <Text dimColor italic size="footnote">
                  They have not filled in a profile yet.
                </Text>
              </Box>
            )}
          {whoPerson === undefined && (
            <Box marginTop={1}>
              <Text dimColor italic size="footnote">
                Their profile shows while they are in the chat.
              </Text>
            </Box>
          )}
          <Box flexDirection="row" flexWrap="wrap" columnGap={1} marginTop={1}>
            {whoPerson !== undefined &&
              wants.dms !== false &&
              whoPerson.noDm !== true &&
              tap('who-dm', `Message ${whoName}`, () => openRoom($, seat, whoId), { icon: 'chat', tone: 'accent' }, 'Message')}
            {whoPerson !== undefined &&
              wants.dms !== false &&
              whoPerson.noDm !== true &&
              tap('who-wave', `Wave at ${whoName}`, () => wave($, seat, whoPerson), { icon: 'hand' }, 'Wave')}
            {/* Muting hides what they say from this person alone. */}
            {tap(
              'who-mute',
              isHushed ? `Unmute ${whoName}` : `Mute ${whoName}`,
              () => toggleMute($, whoId),
              { icon: 'bellOff', tone: isHushed ? 'active' : 'quiet' },
              isHushed ? 'Unmute' : 'Mute',
            )}
            {/* Whoever runs the lobby appoints its moderators. */}
            {isOwner &&
              tap(
                'who-mod',
                crew.mods.includes(whoId) ? `Remove ${whoName} as a moderator` : `Make ${whoName} a moderator`,
                () => setMod($, seat, whoId, crew.mods.includes(whoId)),
                { icon: 'shield', tone: crew.mods.includes(whoId) ? 'active' : 'plain' },
                crew.mods.includes(whoId) ? 'Remove moderator' : 'Make moderator',
              )}
            {/* The owner and moderators shut someone out; only the owner a
                moderator. It asks first. */}
            {isStaff &&
              roleOf(whoId) !== 'OWNER' &&
              (isOwner || roleOf(whoId) !== 'MOD') &&
              tap(
                'who-ban',
                `Ban ${whoName} from the lobby`,
                () => update($, banAsk, now => (now === whoId ? '' : whoId)),
                { icon: 'door', tone: 'danger' },
                'Ban',
              )}
          </Box>
          {banning === whoId && (
            <Box flexDirection="column" marginTop={1} paddingX={1} borderStyle="round" borderColor="#f23f43">
              <Text weight="bold">Ban {whoName}?</Text>
              <Text size="footnote">
                They are removed from the lobby and cannot come back, and what they said there is
                deleted. You can undo the ban in Settings.
              </Text>
              <Box flexDirection="row" columnGap={1}>
                {tap('who-ban-yes', 'Yes, ban them', () => setBan($, seat, whoId, false), {
                  icon: 'door',
                  tone: 'danger',
                })}
                {tap('who-ban-no', 'Cancel', () => update($, banAsk, () => ''), { icon: 'x', tone: 'quiet' })}
              </Box>
            </Box>
          )}
          {/* Bring them into one of this person's private rooms: the invite
              goes to them privately, with a Join button. */}
          {whoPerson !== undefined && myRooms.length > 0 && (
            <Box flexDirection="row" flexWrap="wrap" columnGap={1}>
              {myRooms.slice(0, 3).map(one =>
                tap(
                  `ask:${one.code}`,
                  `Invite ${whoName} to ${one.title}`,
                  () => inviteTo($, seat, whoPerson, one),
                  { icon: 'lock' },
                  `Invite to ${one.title}`,
                ),
              )}
            </Box>
          )}
          <Box flexDirection="row" marginTop={1}>
            {backChip}
          </Box>
        </Box>
      )
    }

    // Settings, behind the small icon at the end of the tabs: each one a
    // box that is ticked while it is on.
    if (current === SETTINGS) {
      const tick = (key: keyof ChatPrefs, label: string) =>
        tap(
          `set-${key}`,
          `${label}: ${wants[key] ? 'on' : 'off'}`,
          () => setPref($, seat, key, !wants[key]),
          { icon: wants[key] ? 'check' : 'box', tone: wants[key] ? 'accent' : 'plain' },
          label,
        )
      const looked = await read($, shade)

      return (
        <Box flexDirection="column">
          {title}
          {tabs}
          {callBar}
          <Box flexDirection="column" marginTop={1}>
            <Text weight="bold">Settings</Text>
            <Text dimColor size="footnote">
              These change the chat for you alone.{seat.version === '' ? '' : ` Version ${seat.version}${hasUpdate ? `: ${newest} is out` : ''}.`}
            </Text>
          </Box>
          <Box flexDirection="column" marginTop={1}>
            <Text weight="semibold" size="footnote">
              Language
            </Text>
            <Box flexDirection="row">{tick('filter', 'Filter language')}</Box>
            <Text dimColor size="footnote">
              Hides bad words in the messages you read.
            </Text>
          </Box>
          <Box flexDirection="column" marginTop={1}>
            <Text weight="semibold" size="footnote">
              Private messages
            </Text>
            <Box flexDirection="row">{tick('dms', 'Private messages')}</Box>
            <Text dimColor size="footnote">
              Off: nobody can message you privately, and you cannot message them. The lobby and rooms are as before.
            </Text>
          </Box>
          <Box flexDirection="column" marginTop={1}>
            <Text weight="semibold" size="footnote">
              Links
            </Text>
            <Box flexDirection="row">{tick('links', 'Show links')}</Box>
            <Text dimColor size="footnote">
              Off: a link someone posts shows as dots, like https://{'\u2022\u2022\u2022\u2022\u2022'}.com. On: links
              are shown and can be opened. Only open ones from people you trust.
            </Text>
          </Box>
          <Box flexDirection="column" marginTop={1}>
            <Text weight="semibold" size="footnote">
              Alerts
            </Text>
            <Box flexDirection="row" flexWrap="wrap" columnGap={1}>
              {ALERTS.map(one =>
                tap(
                  `set-alerts:${one}`,
                  one === 'all' ? 'Every message' : one === 'mentions' ? 'Private messages and mentions' : 'No alerts',
                  () => setAlerts($, seat, one),
                  { icon: one === 'off' ? 'bellOff' : 'bell', tone: alerting === one ? 'active' : 'plain' },
                  one === 'all' ? 'Everything' : one === 'mentions' ? 'DMs and mentions' : 'Off',
                ),
              )}
            </Box>
            <Box flexDirection="row" flexWrap="wrap" columnGap={1}>
              {tick('sound', 'Sound')}
              {tick('quiet', 'Hold alerts while Claude works')}
            </Box>
            <Text dimColor size="footnote">
              A short sound with each alert; a private message or a mention has its own.
            </Text>
          </Box>
          <Box flexDirection="column" marginTop={1}>
            <Text weight="semibold" size="footnote">
              Colours
            </Text>
            <Box flexDirection="row" flexWrap="wrap" columnGap={1}>
              {SHADES.map(one =>
                tap(`set-shade:${one}`, `Colours: ${one}`, () => chooseShade($, one), { tone: looked === one ? 'active' : 'plain' }, one),
              )}
            </Box>
            <Text dimColor size="footnote">
              Auto follows the app. Pick light or dark if the chat does not match it.
            </Text>
          </Box>
          {/* Who is shut out, for those who can let them back in. */}
          {isStaff && (
            <Box flexDirection="column" marginTop={1}>
              <Text weight="semibold" size="footnote">
                Banned from the lobby
              </Text>
              {outList.length === 0 ? (
                <Text dimColor size="footnote">
                  Nobody. To ban someone, open their profile and press Ban.
                </Text>
              ) : (
                outList.map(one => (
                  <Box flexDirection="row" alignItems="center" columnGap={1}>
                    <Text>{one.name}</Text>
                    {tap(
                      `unban:${one.id}`,
                      `Let ${one.name} back into the lobby`,
                      () => setBan($, seat, one.id, true),
                      { icon: 'check', tone: 'accent' },
                      'Unban',
                    )}
                  </Box>
                ))
              )}
            </Box>
          )}
          <Box flexDirection="row" marginTop={1}>
            {backChip}
          </Box>
        </Box>
      )
    }

    // Private rooms: make one, join one by its code, and the ones this
    // person is in.
    if (current === ROOMS) {
      return (
        <Box flexDirection="column">
          {title}
          {tabs}
          {callBar}
          <Box flexDirection="column" marginTop={1}>
            <Text weight="bold">Private rooms</Text>
            <Text dimColor>
              A room for you and the people you invite: your team, your class, your friends. Anyone
              with the code can join and read it.
            </Text>
          </Box>
          <Box flexDirection="column" marginTop={1} paddingX={1} borderStyle="round" borderColor="#5865f2">
            <Text weight="semibold">Make a room</Text>
            <Input
              key="room-new"
              label="name"
              placeholder="team rocket"
              submitLabel="create"
              value=""
              autoFocus
              onSubmit={value => {
                void createRoom($, seat, value)
              }}
            />
          </Box>
          <Box flexDirection="column" paddingX={1} borderStyle="round" borderColor="promptBorder">
            <Text weight="semibold">Have an invite code?</Text>
            <Input
              key="room-code"
              label="code"
              placeholder="XXXX-XXXX"
              submitLabel="join"
              value=""
              onSubmit={value => {
                void joinRoom($, seat, value)
              }}
            />
          </Box>
          {myRooms.length > 0 && (
            <Box flexDirection="column" marginTop={1}>
              <Text weight="bold">Your rooms</Text>
              {myRooms.map(one => (
                <Box flexDirection="column" marginTop={1}>
                  <Text>
                    <Text weight="bold">{one.title}</Text>
                    <Text dimColor>
                      {' '}
                      {SEP} {one.here} of {one.members} here {SEP} code{' '}
                    </Text>
                    <Text mono color="suggestion">
                      {pretty(one.code)}
                    </Text>
                  </Text>
                  <Box flexDirection="row" columnGap={1}>
                    {tap(`open:${one.code}`, 'Open', () => openRoom($, seat, roomId(one.code)), {
                      icon: 'lock',
                      tone: 'active',
                    })}
                    {tap(
                      `invite:${one.code}`,
                      'Copy invite',
                      async press => {
                        const copied = await $.ui
                          .copy({ text: inviteOf(one), surface: press.surface })
                          .catch(() => undefined)
                        $.ui.toast(
                          copied?.isCopied === true
                            ? 'Invite copied. Paste it to whoever you want in the room.'
                            : `Invite code: ${pretty(one.code)}`,
                        )
                      },
                      { icon: 'copy' },
                    )}
                    {tap(`quit:${one.code}`, 'Leave', () => leaveRoom($, seat, one.code), {
                      icon: 'door',
                      tone: 'quiet',
                    })}
                  </Box>
                </Box>
              ))}
            </Box>
          )}
        </Box>
      )
    }

    const floor = wiped[keyOf(current)] ?? 0
    // The emoji people put on messages: by message, each emoji with who put
    // it there. A later "unreact" takes that person's emoji off again.
    const reactions = new Map<number, Map<string, Set<string>>>()
    for (const line of all) {
      if ((line.kind !== 'react' && line.kind !== 'unreact') || line.ref === undefined) continue
      const onIt = reactions.get(line.ref) ?? new Map<string, Set<string>>()
      const who = onIt.get(line.text) ?? new Set<string>()
      if (line.kind === 'react') who.add(line.from)
      else who.delete(line.from)
      if (who.size === 0) onIt.delete(line.text)
      else onIt.set(line.text, who)
      if (onIt.size === 0) reactions.delete(line.ref)
      else reactions.set(line.ref, onIt)
    }

    // Messages their authors rewrote or deleted since they were received.
    const edits = new Map<number, string>()
    const gone = new Set<number>()
    for (const line of all) {
      if (line.ref === undefined) continue
      if (line.kind === 'edit') edits.set(line.ref, line.text)
      else if (line.kind === 'delete') gone.add(line.ref)
    }

    // Every message by its id, as it reads now, for the line a reply quotes.
    const byId = new Map(all.map(line => [line.id, line]))
    const needle = finding.trim().toLowerCase()

    // Nothing is shown past its time: 90 days, or the shorter time a room chose.
    const keptFor = (info?.keep ?? KEEP_DAYS) * 86_400_000
    const view = all
      .filter(
        line =>
          line.id > floor &&
          (line.ts === 0 || Date.now() - line.ts < keptFor) &&
          (line.kind === 'say' ||
            line.kind === 'join' ||
            line.kind === 'leave' ||
            line.kind === 'rename' ||
            line.kind === 'note') &&
          !gone.has(line.id) &&
          // Someone this person muted is not shown.
          (line.isMine || !silenced.includes(line.from)) &&
          homeOf(line) === keyOf(current) &&
          // Coming and going is shown in a room, never in the lobby.
          (line.room !== undefined || (line.kind !== 'join' && line.kind !== 'leave')),
      )
      .map(line => {
        const text = tidy(edits.get(line.id) ?? line.text)

        return text === line.text ? line : { ...line, text }
      })
      // While searching, only what was said that holds the words.
      .filter(
        line =>
          needle === '' ||
          (line.kind === 'say' &&
            (line.text.toLowerCase().includes(needle) || line.name.toLowerCase().includes(needle))),
      )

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

    // Today's question stands at the top of the lobby until it is put away.
    const day = today()
    const question = QUESTIONS[day % QUESTIONS.length] ?? ''
    // The tips come first for someone new; the question waits its turn.
    const hasTips = current === '' && !knowsTips && scrolled === 0 && needle === ''
    const hasQuestion = current === '' && putAway !== day && scrolled === 0 && !hasTips && needle === ''
    const asked = Svg === undefined || !hasQuestion ? undefined : card(width, "Today's question", question)

    // The newest messages that fit, or an older page when scrolled back.
    // Fitted message by message, so a long run from one person is cut to
    // what fits and never hidden whole.
    const columns = Math.max(16, e.props.bodyColumns - 2)
    const textMax = Math.max(120, Math.min(width, 470) - 40) - 28
    // What stands above and below the messages. Where the panel draws its
    // own look this is added up in pixels, part by part, so the message
    // field and the buttons under it are never pushed out of sight.
    const inVoiceHere = myCall.room === (isRoom(current) ? current.slice(1) : 'lobby')
    // The GIF picker's tiles, and how many rows they wrap onto.
    const gifTiles =
      isGifing && Svg !== undefined
        ? seat.gifHits.flatMap(id => {
            const held = seat.gifs[id]

            return held === undefined || held === null
              ? []
              : [{ id, drawn: gifArt(held.data, held.w, held.h, 150, 80) }]
          })
        : []
    let gifRows = gifTiles.length > 0 ? 1 : 0
    let gifAcross = 0
    for (const one of gifTiles) {
      if (gifAcross > 0 && gifAcross + 8 + one.drawn.width > width) {
        gifRows += 1
        gifAcross = one.drawn.width
      } else {
        gifAcross += (gifAcross > 0 ? 8 : 0) + one.drawn.width
      }
    }
    // The emoji picker: how many rows its emoji wrap onto.
    const emojiRows = Math.max(1, Math.ceil((EMOJI.length * (chip(EMOJI[0] ?? '').width + 8)) / width))
    const gifTall = isGifing ? 8 + 40 + CELL_TALL + 8 + gifRows * 88 + 8 + CELL_TALL : 0
    const around =
      40 + // the strip across the top
      12 +
      tabRows * CHIP_TALL +
      (myCall.room === '' ? 0 : 5 * CELL_TALL) +
      (current === '' ? 0 : CHIP_TALL) + // a room's or a private chat's own row
      ((current === '' || info !== undefined) && !inVoiceHere
        ? CHIP_TALL + (talkers.length > 0 ? 34 : 0)
        : 0) +
      (asking === '' ? 0 : 7 * CELL_TALL) +
      (info?.topic === undefined ? 0 : CELL_TALL) +
      (info?.pin === undefined ? 0 : CELL_TALL) +
      (info !== undefined && listing ? 2 * CELL_TALL + CHIP_TALL : 0) +
      (needle === '' ? 0 : CHIP_TALL) +
      (hasTips ? CELL_TALL + card(width, 'Welcome', TIPS, undefined, true).height + CHIP_TALL : 0) +
      (hasUpdate ? 3 * CELL_TALL + (showsSteps ? 8 * CELL_TALL : 0) : 0) +
      (hasQuestion ? CELL_TALL + (asked?.height ?? 3 * CELL_TALL) + CHIP_TALL : 0) +
      CELL_TALL + // the gap over the messages
      CHIP_TALL + // who is typing, and the arrows to older and newer
      (answering > 0 ? CHIP_TALL : 0) +
      (rewriting > 0 ? CHIP_TALL : 0) +
      (isPicking ? emojiRows * CHIP_TALL + 8 : 0) +
      gifTall +
      40 + // the message field
      8 +
      CHIP_TALL // the buttons under it
    const overhead =
      Svg !== undefined
        ? Math.ceil(around / CELL_TALL)
        : 2 +
          4 +
          // A room's header holds more: its topic, its pinned message, voice.
          (isRoom(current) ? 5 : 3) +
          (hasTips ? 5 : 0) +
          (myCall.room === '' ? 0 : 5) +
          (asking === '' ? 0 : 6) +
          (hasQuestion ? 5 : 0) +
          1 +
          4 +
          (isPicking ? 3 : 0) +
          4
    const budget = Math.max(6, (e.props.scroll?.bodyRows ?? 24) - overhead)
    // A row of emoji under a message takes room too.
    const costOf = (line: ChatLine) => plainCost(line) + (reactions.has(line.id) ? 2 : 0)
    const plainCost = (line: ChatLine) =>
      line.kind !== 'say'
        ? 1
        : line.text.startsWith('/me ')
          ? 1
          : gifOf(line.text) !== undefined
            ? Svg === undefined
              ? 1
              : 6
            : artOf(line.text) !== undefined
            ? Svg === undefined
              ? 1
              : 6
            : pollOf(line.text) !== undefined || inviteIn(line.text) !== undefined
              ? 8
              : Svg === undefined
                ? wrapped(line.text, columns)
                : flatLines(width, line.text, line.ref !== undefined) +
                  (wants.links === true ? urlsOf(line.text).length * 4 : 0)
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
      // Where the panel draws its own look, the list is as tall as the room
      // left for it and cut there by the surface, so it is filled past full:
      // the oldest message on show may be cut at its top, as in any chat
      // scrolled up, and no room is left empty. Elsewhere only what fits
      // whole is taken.
      if (
        from < upTo.length &&
        (Svg === undefined ? used + costOf(line) + heading > budget : used >= budget)
      ) {
        break
      }
      used += costOf(line) + heading
      from -= 1
    }
    const shown = upTo.slice(from)
    const hasOlder = from > 0
    const page = Math.max(1, shown.length - 1)
    // More may be kept on the server than the panel holds.
    const canLoadEarlier =
      !hasOlder && view.length > 0 && needle === '' && !ended.includes(keyOf(current))
    // This conversation's voice room, and who is in it.
    const voiceRoom = isRoom(current) ? current.slice(1) : 'lobby'

    const now = Date.now()
    const fit: Group[] = []
    let lastDay = dayOf(now)
    for (const line of shown) {
      if (line.ts > 0 && dayOf(line.ts) !== lastDay) {
        lastDay = dayOf(line.ts)
        fit.push({ kind: 'day', id: line.id, text: dayLabel(line.ts, now) })
      }
      if (line.id === firstNew) fit.push({ kind: 'new', id: line.id })
      // "/me waves" reads as something the person did, not something said.
      if (line.kind !== 'say' || line.text.startsWith('/me ')) {
        fit.push({
          kind: 'note',
          id: line.id,
          text:
            line.kind === 'rename'
              ? line.text
              : `${line.name} ${line.kind === 'say' ? line.text.slice(4) : line.text}`,
        })
        continue
      }
      const last = fit.at(-1)
      if (
        last?.kind === 'said' &&
        last.name === line.name &&
        last.isMine === line.isMine &&
        line.ts - last.ts < 5 * 60_000 &&
        // A sticker, a poll or an invite stands alone, under its own heading.
        !standsAlone(line.text) &&
        !standsAlone(last.texts[0] ?? '')
      ) {
        last.texts.push(line.text)
        last.ids.push(line.id)
        last.edited.push(edits.has(line.id))
        last.refs.push(line.ref)
      } else {
        fit.push({
          kind: 'said',
          id: line.id,
          name: line.name,
          ts: line.ts,
          isMine: line.isMine,
          from: line.from,
          texts: [line.text],
          ids: [line.id],
          edited: [edits.has(line.id)],
          refs: [line.ref],
        })
      }
    }

    const typists = writing
      .filter(one =>
        current === ''
          ? !one.isPrivate && one.room === undefined
          : isRoom(current)
            ? one.room === current.slice(1)
            : one.isPrivate && one.id === current,
      )
      .map(one => one.name)
    const typingLine =
      typists.length === 0
        ? ''
        : typists.length === 1
          ? `${typists[0]} is typing...`
          : `${typists.slice(0, 2).join(' and ')}${typists.length > 2 ? ' and others' : ''} are typing...`

    const where = current === '' ? '#lobby' : isRoom(current) ? (info?.title ?? 'this room') : peerName

    // One person's run of messages, in the panel's own look or as text.
    const run = (group: Extract<Group, { kind: 'said' }>) => {
      const art = artOf(group.texts[0] ?? '')
      const isCall = !group.isMine && group.texts.some(text => mentions(text, mine))
      // A person takes back their own; whoever runs or moderates the lobby,
      // anything said where everyone there can read it.
      const canDelete = group.isMine || (isStaff && (current === '' || isRoom(current)))
      const trash = flatTool('trash')
      // The trash can beside the name: it opens the row that holds Delete.
      const bin =
        !canDelete || Svg === undefined ? null : (
          <Button
            key={`bin:${group.id}`}
            plain
            label={group.isMine ? 'Delete your message' : `Delete the message of ${group.name}`}
            onPress={() => update($, picked, now => (now === group.id ? 0 : group.id))}
          >
            <Svg source={trash.svg} alt="Delete" width={trash.width} height={trash.height} />
          </Button>
        )
      const heading = (
        <Text>
          {badge(group.name, group.isMine)}{' '}
          <Text weight="bold" color={group.isMine ? 'suggestion' : inkOf(group.name)}>
            {group.name}
          </Text>
          <Text dimColor size="footnote">
            {'  '}
            {clock(group.ts)}
          </Text>
        </Text>
      )
      const gifId = gifOf(group.texts[0] ?? '')
      if (art !== undefined || gifId !== undefined) {
        if (Svg === undefined) {
          return (
            <Box flexDirection="column" marginTop={1}>
              {heading}
              <Box paddingLeft={4}>
                <Text italic color="suggestion">
                  [{art?.alt ?? 'GIF'}]
                </Text>
              </Box>
            </Box>
          )
        }
        // The same round badge and name as over a bubble, then the sticker
        // or the GIF at its own size.
        const plate = nameplate(
          group.name,
          [clock(group.ts), roleOf(group.from) ?? ''].filter(Boolean).join(` ${SEP} `),
          faceOf(group.from),
        )
        const size = art === undefined ? null : /width="(\d+)" height="(\d+)"/.exec(art.svg)
        const held = gifId === undefined ? undefined : seat.gifs[gifId]
        const moving =
          gifId === undefined
            ? undefined
            : gifArt(held?.data, held?.w ?? 100, held?.h ?? 100, Math.max(120, width - 80), GIF_TALL)

        return (
          <Box flexDirection="column" marginTop={1} alignItems="flex-start">
            <Box flexDirection="row" alignItems="center">
              <Button
                key={`who:${group.id}`}
                plain
                label={`Open the profile of ${group.name}`}
                onPress={() => openWho($, seat, group.from)}
              >
                <Svg source={plate.svg} alt={group.name} width={plate.width} height={plate.height} />
              </Button>
              {bin}
            </Box>
            <Box paddingLeft={5}>
              {moving !== undefined ? (
                <Svg
                  source={moving.svg}
                  alt={`A GIF from ${group.name}`}
                  width={moving.width}
                  height={moving.height}
                />
              ) : (
                <Svg
                  source={art?.svg ?? ''}
                  alt={art?.alt ?? ''}
                  width={Number(size?.[1] ?? 96)}
                  height={Number(size?.[2] ?? 96)}
                  isInteractive
                />
              )}
            </Box>
            {chosen === group.id && canDelete && (
              <Box flexDirection="row" paddingLeft={5}>
                {tap('delete', 'Delete', () => remove($, seat, group.id), { icon: 'trash', tone: 'danger' })}
              </Box>
            )}
          </Box>
        )
      }
      // The emoji on any message of the run, added up; a new one goes on the
      // newest message.
      const tally = new Map<string, { count: number; isMine: boolean }>()
      for (const id of group.ids) {
        for (const [emoji, who] of reactions.get(id) ?? []) {
          const sofar = tally.get(emoji) ?? { count: 0, isMine: false }
          tally.set(emoji, {
            count: sofar.count + who.size,
            isMine: sofar.isMine || who.has(seat.pid),
          })
        }
      }
      const target = group.ids.at(-1) ?? group.id
      const author = here.find(person => person.id === group.from)
      if (Svg !== undefined) {
        // Laid out as Discord lays a message: badge, name and time, then the
        // words, with no bubble, whoever wrote it.
        // A poll and a room invite are drawn as a line of their own, with
        // their buttons under it.
        const poll = pollOf(group.texts[0] ?? '')
        const invited = inviteIn(group.texts[0] ?? '')
        const drawn = flat(
          width - FACE_WIDE,
          group.name,
          clock(group.ts),
          poll !== undefined
            ? [{ text: `**Poll:** ${poll.question}`, isEdited: false }]
            : invited !== undefined
              ? [{ text: `invites you to the private room **${invited.title}**`, isEdited: false }]
              : group.texts.map((text, i) => {
                  // The message a reply answers, as it reads now.
                  const ref = group.refs[i]
                  const answered = ref === undefined ? undefined : byId.get(ref)
                  const quote =
                    ref === undefined
                      ? undefined
                      : gone.has(ref)
                        ? { name: 'a deleted message', text: '' }
                        : answered === undefined
                          ? { name: 'an earlier message', text: '' }
                          : { name: answered.name, text: plainOf(tidy(edits.get(ref) ?? answered.text)) }

                  return {
                    text,
                    isEdited: group.edited[i] === true,
                    ...(quote === undefined ? {} : { quote }),
                  }
                }),
          isCall,
          undefined,
          'body',
        )
        const face = flatFace(group.name, faceOf(group.from))
        const head = flatHead(group.name, clock(group.ts), roleOf(group.from))
        // A hidden link gets no card and nothing to press.
        const links = wants.links === true ? [...new Set(group.texts.flatMap(urlsOf))].slice(0, 3) : []
        const isChosen = chosen === group.id
        const newest = group.texts.at(-1) ?? ''

        return (
          <Box flexDirection="column" marginTop="sm" alignItems="flex-start">
            {/* The face and the name open that person's profile. Pressing
                the words opens the message's row of emoji and, for someone
                else's, Reply. */}
            <Box flexDirection="row" alignItems="flex-start">
              <Button
                key={`who:${group.id}`}
                plain
                label={`Open the profile of ${group.name}`}
                onPress={() => openWho($, seat, group.from)}
              >
                <Svg source={face.svg} alt={group.name} width={face.width} height={face.height} />
              </Button>
              <Box flexDirection="column" alignItems="flex-start">
                <Box flexDirection="row" alignItems="center">
                  <Button
                    key={`name:${group.id}`}
                    plain
                    label={`${group.name}, ${clock(group.ts)}. Press to open their profile.`}
                    onPress={() => openWho($, seat, group.from)}
                  >
                    <Svg source={head.svg} alt={`${group.name}, ${clock(group.ts)}`} width={head.width} height={head.height} />
                  </Button>
                  {bin}
                </Box>
                <Button
                  key={`msg:${group.id}`}
                  plain
                  label={`${group.name}: ${group.texts.join(' / ')}. Press to react or reply.`}
                  onPress={() => update($, picked, now => (now === group.id ? 0 : group.id))}
                >
                  <Svg
                    source={drawn.svg}
                    alt={`${group.name}: ${group.texts.join(' / ')}`}
                    width={drawn.width}
                    height={drawn.height}
                  />
                </Button>
              </Box>
            </Box>
            {/* A link as a card that says where it leads, with the link
                itself under it to press. */}
            {links.map(url => {
              const preview = linkCard(width, url)

              return (
                <Box flexDirection="column" paddingLeft={6}>
                  <Svg source={preview.svg} alt={`Link to ${url}`} width={preview.width} height={preview.height} />
                  <Text size="footnote">
                    <Link href={url}>Open link</Link>
                  </Text>
                </Box>
              )
            })}
            {/* A poll's choices: press one to vote, again to take it back.
                A vote is kept as that choice's number put on the message. */}
            {poll !== undefined && (
              <Box flexDirection="row" flexWrap="wrap" columnGap={1} paddingLeft={6}>
                {poll.options.map((option, i) => {
                  const voters = reactions.get(group.id)?.get(String(i + 1))
                  const isMyVote = voters?.has(seat.pid) === true

                  return tap(
                    `vote:${group.id}:${i}`,
                    `${option}: ${voters?.size ?? 0}`,
                    () => react($, seat, group.id, String(i + 1), isMyVote),
                    { tone: isMyVote ? 'active' : 'plain' },
                  )
                })}
              </Box>
            )}
            {invited !== undefined && (
              <Box flexDirection="row" paddingLeft={6}>
                {tap(
                  `join:${group.id}`,
                  myRooms.some(one => one.code === invited.code) ? 'Open room' : 'Join room',
                  () => joinRoom($, seat, invited.code),
                  { icon: 'lock', tone: 'accent' },
                )}
              </Box>
            )}
            {tally.size > 0 && poll === undefined && (
              <Box flexDirection="row" flexWrap="wrap" columnGap={1} paddingLeft={6}>
                {[...tally].map(([emoji, one], i) =>
                  tap(
                    `on:${target}:${i}`,
                    `${emoji} ${one.count}`,
                    () => react($, seat, target, emoji, one.isMine),
                    { tone: one.isMine ? 'accent' : 'plain' },
                  ),
                )}
              </Box>
            )}
            {isChosen && (
              <Box flexDirection="row" flexWrap="wrap" columnGap={1} paddingLeft={6}>
                {REACTIONS.map((emoji, i) =>
                  tap(`react:${i}`, emoji, () =>
                    react($, seat, target, emoji, tally.get(emoji)?.isMine === true),
                  ),
                )}
                {tap('reply', 'Reply', () => reply($, seat, target), { icon: 'chat', tone: 'accent' })}
                {/* Anyone in a room can pin one of its messages to the top. */}
                {info !== undefined &&
                  tap(
                    'pin',
                    info.pin?.id === target ? 'Unpin' : 'Pin',
                    () => setPin($, seat, info.code, info.pin?.id === target ? 0 : target),
                    { tone: info.pin?.id === target ? 'active' : 'plain' },
                  )}
                {!group.isMine &&
                  tap(
                    'profile',
                    `Profile of ${group.name}`,
                    () => openWho($, seat, group.from),
                    { person: group.name },
                    'Profile',
                  )}
                {/* A person's own message (the newest of the run) can be
                    rewritten or taken back; a sticker only taken back. */}
                {group.isMine &&
                  artOf(newest) === undefined &&
                  tap('edit', 'Edit', () => startEdit($, seat, target, edits.get(target) ?? byId.get(target)?.text ?? newest), { icon: 'pencil', tone: 'accent' })}
                {canDelete &&
                  tap('delete', 'Delete', () => remove($, seat, target), { icon: 'trash', tone: 'danger' })}
              </Box>
            )}
          </Box>
        )
      }

      return (
        <Box flexDirection="column" marginTop={1}>
          {heading}
          {tally.size > 0 && (
            <Box paddingLeft={4}>
              <Text dimColor>
                {[...tally].map(([emoji, one]) => `${emoji} ${one.count}`).join('  ')}
              </Text>
            </Box>
          )}
          <Box flexDirection="column" paddingLeft={4}>
            {group.texts.map(text => (
              <Text color={isCall ? 'warning' : undefined} weight={isCall ? 'semibold' : undefined}>
                {piecesOf(text).map(piece =>
                  piece.kind === 'link' && wants.links === true ? (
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
            ))}
          </Box>
        </Box>
      )
    }

    // A quiet line: a day, "new", or someone coming into a room.
    const quiet = (text: string, accent?: 'new') => {
      if (Svg === undefined) {
        return accent === 'new' ? (
          <Text color="error" weight="semibold" size="footnote">
            -- {text} --
          </Text>
        ) : (
          <Text dimColor italic size="footnote">
            {SEP} {text}
          </Text>
        )
      }
      const drawn = divider(width, text, accent === 'new' ? '#f23f43' : undefined)

      return <Svg source={drawn.svg} alt={text} width={drawn.width} height={drawn.height} />
    }

    return (
      // As tall as the panel, in the rows the surface says it has (less one,
      // so nothing is ever pushed out of sight): the messages take what the
      // rest leaves, and the message field and the buttons under it stand at
      // the panel's bottom edge.
      <Box
        flexDirection="column"
        {...(Svg === undefined ? {} : { height: Math.max(12, (e.props.scroll?.bodyRows ?? 24) - 1) })}
      >
        {title}
        {tabs}
        {callBar}
        {updateNote}

        {current === '' ? (
          // Who is here is on the People tab; where nothing is drawn, a
          // line names them.
          Svg !== undefined ? null : (
            <Box flexDirection="row" justifyContent="space-between" alignItems="center" flexWrap="wrap">
              <Text dimColor wrap="truncate-end">
                {others.length > 0
                  ? `with ${others.map(person => person.name).join(', ')}`
                  : 'Just you here right now.'}
              </Text>
              {inviteChip}
            </Box>
          )
        ) : isRoom(current) ? (
          <Box flexDirection="row" justifyContent="space-between" flexWrap="wrap">
            <Text dimColor wrap="truncate-end">
              private room {SEP} {info === undefined ? 'not a member' : `${info.here} of ${info.members} here`}
              {info !== undefined && (
                <Text mono color="suggestion">
                  {'  '}
                  {pretty(info.code)}
                </Text>
              )}
            </Text>
            {info !== undefined && (
              <Box flexDirection="row" columnGap={1}>
                {tap(
                  'invite',
                  'Copy invite',
                  async press => {
                    const copied = await $.ui
                      .copy({ text: inviteOf(info), surface: press.surface })
                      .catch(() => undefined)
                    $.ui.toast(
                      copied?.isCopied === true
                        ? 'Invite copied. Paste it to whoever you want in the room.'
                        : `Invite code: ${pretty(info.code)}`,
                    )
                  },
                  { icon: 'copy', tone: 'accent' },
                )}
                {tap(
                  'members',
                  listing ? 'Hide who is in this room' : 'Show who is in this room',
                  () => update($, showMembers, now => !now),
                  { icon: 'people', tone: listing ? 'active' : 'plain' },
                  String(info.members),
                )}
                {tap('quit', 'Leave', () => leaveRoom($, seat, info.code), { icon: 'door', tone: 'quiet' })}
              </Box>
            )}
          </Box>
        ) : (
          <Box flexDirection="row" justifyContent="space-between" flexWrap="wrap">
            <Text dimColor wrap="truncate-end">
              private chat {SEP}{' '}
              {peer === undefined
                ? 'away, will see it when back'
                : (moodOf(peer.mood)?.label ?? 'here now')}
            </Text>
            <Box flexDirection="row" columnGap={1}>
              {peer !== undefined && tap('wave', 'Wave', () => wave($, seat, peer), { icon: 'hand' })}
              {tap('close', 'Close', () => closeRoom($, seat, current), { icon: 'x', tone: 'quiet' })}
            </Box>
          </Box>
        )}

        {/* Voice: a button that starts this conversation's call from the
            panel, and who is in it now. Shown while this person is not
            already in it (the call bar above takes over then). */}
        {(current === '' || info !== undefined) && myCall.room !== voiceRoom && (
          <Box flexDirection="column">
            <Box flexDirection="row" alignItems="center" justifyContent="space-between" flexWrap="wrap">
              <Box flexDirection="row" alignItems="center" columnGap={1}>
            {dialing === voiceRoom
              ? tap('voice-cancel', 'Cancel joining voice', () => stopVoice($, seat), { icon: 'x', tone: 'quiet' }, 'Connecting voice... cancel')
              : tap(
                  'voice-join',
                  'Join voice',
                  () => startVoice($, seat, voiceRoom, where.replace(/^#/, '')),
                  { icon: 'mic', tone: 'accent' },
                )}
                {(talkers.length === 0 || Svg === undefined) && (
                  <Text dimColor size="footnote" wrap="truncate-end">
                    {talkers.length > 0
                      ? `in voice now: ${talkers.map(one => one.name).join(', ')}`
                      : 'nobody in voice yet'}
                  </Text>
                )}
              </Box>
              {current === '' && Svg !== undefined && inviteChip}
            </Box>
            {talkers.length > 0 && Svg !== undefined && (
              <Svg
                source={voiceRow(width, talkers).svg}
                alt={`In voice now: ${talkers.map(one => one.name).join(', ')}`}
                width={width}
                height={34}
              />
            )}
          </Box>
        )}

        {/* The first time, say plainly what joining does before doing it. */}
        {asking !== '' && (
          <Box flexDirection="column" paddingX={1} borderStyle="round" borderColor="#5865f2">
            <Text weight="bold">Turn on voice?</Text>
            <Text dimColor size="footnote">
              This turns on your microphone for this call. The call runs in the background on this
              computer, using Chrome or Edge with no window, and sound goes straight between the
              people in it. It stops when you press Leave or close this session.
            </Text>
            <Box flexDirection="row" columnGap={1}>
              {tap('voice-start', 'Start voice', () => launchVoice($, seat, asking, voiceTitle), {
                icon: 'mic',
                tone: 'active',
              })}
              {tap('voice-no', 'Cancel', () => update($, voiceAsk, () => ''), { icon: 'x', tone: 'quiet' })}
            </Box>
          </Box>
        )}

        {/* What a room is about, the message pinned to its top, and who
            belongs to it. */}
        {info?.topic !== undefined && (
          <Text wrap="truncate-end">
            <Text weight="semibold">Topic: </Text>
            {tidy(info.topic)}
          </Text>
        )}
        {info?.pin !== undefined && (
          <Text wrap="truncate-end" color="#5865f2">
            <Text weight="semibold">Pinned: </Text>
            {info.pin.name}: {brief(tidy(info.pin.text))}
          </Text>
        )}
        {info !== undefined && listing && (
          <Text dimColor size="footnote">
            In this room: {(info.people ?? []).map(one => `${one.name}${one.isHere ? '' : ' (away)'}`).join(', ')}
          </Text>
        )}
        {/* How long this room keeps its messages: anyone in it can choose. */}
        {info !== undefined && listing && (
          <Box flexDirection="row" alignItems="center" flexWrap="wrap" columnGap={1}>
            <Text dimColor size="footnote">
              Messages disappear after
            </Text>
            {KEEP_CHOICES.map(days =>
              tap(
                `keep:${days}`,
                `Keep this room's messages for ${days === 1 ? 'a day' : `${days} days`}`,
                () => setKeep($, seat, info.code, days),
                { tone: (info.keep ?? KEEP_DAYS) === days ? 'active' : 'plain' },
                days === 1 ? '1 day' : `${days} days`,
              ),
            )}
          </Box>
        )}

        {needle !== '' && (
          <Box flexDirection="row" alignItems="center" columnGap={1}>
            <Text weight="semibold" size="footnote">
              {plural(view.length, 'message')} with "{finding.trim()}"
            </Text>
            {tap('find-clear', 'Clear search', () => update($, query, () => ''), { icon: 'x', tone: 'quiet' }, 'Clear')}
          </Box>
        )}

        {/* How the panel works, shown until it is put away for good. */}
        {hasTips && (
          <Box flexDirection="column" marginTop={1}>
            {Svg === undefined ? (
              <Text dimColor>
                Welcome! {TIPS} {'\u{2764}\u{FE0F}'}
              </Text>
            ) : (
              <Svg
                source={card(width, 'Welcome', TIPS, undefined, true).svg}
                alt={`Welcome! ${TIPS}`}
                width={width}
                height={card(width, 'Welcome', TIPS, undefined, true).height}
              />
            )}
            <Box flexDirection="row" justifyContent="flex-end">
              {tap('tips-close', 'Got it', () => dismissTips($), { tone: 'quiet' })}
            </Box>
          </Box>
        )}

        {hasQuestion && (
          <Box flexDirection="column" marginTop={1}>
            {Svg === undefined || asked === undefined ? (
              <Box flexDirection="column" paddingX={1} borderStyle="round" borderColor="suggestion">
                <Text color="suggestion" weight="semibold" size="footnote">
                  Today's question
                </Text>
                <Text weight="semibold">{question}</Text>
              </Box>
            ) : (
              <Svg source={asked.svg} alt={`Today's question: ${question}`} width={asked.width} height={asked.height} />
            )}
            <Box flexDirection="row" justifyContent="flex-end">
              {tap('hide-question', 'Hide for today', () => hideQuestion($), { icon: 'x', tone: 'quiet' })}
            </Box>
          </Box>
        )}

        {/* As tall as the room it was fitted to, its messages at the foot, so
            the message box stays at the bottom of the panel. */}
        <Box
          flexDirection="column"
          marginTop={1}
          justifyContent="flex-end"
          {...(Svg === undefined
            ? { minHeight: budget }
            : { flexGrow: 1, flexShrink: 1, overflow: 'hidden' as const })}
        >
          {fit.length === 0 && (
            <Text dimColor italic>
              {current === ''
                ? 'No messages yet. Answer the question above to get things going.'
                : isRoom(current)
                  ? 'Nothing here yet. Copy the invite and bring someone in.'
                  : `Nothing yet. Say hi to ${peerName}.`}
            </Text>
          )}
          {fit.map(group =>
            group.kind === 'said'
              ? run(group)
              : group.kind === 'new'
                ? quiet('new', 'new')
                : quiet(group.text),
          )}
        </Box>

        {/* Who is writing: dots that bounce where the surface animates SVG,
            words elsewhere. The row is kept when nobody is, so the message
            bar does not jump. */}
        <Box flexDirection="row" justifyContent="space-between" alignItems="center">
          <Box flexGrow={1} flexShrink={1}>
            {Svg === undefined || typingLine === '' ? (
              <Text dimColor italic size="footnote" wrap="truncate-end">
                {typingLine === '' ? ' ' : typingLine}
              </Text>
            ) : (
              <Svg
                source={typingDots(typingLine.replace('...', '')).svg}
                alt={typingLine}
                width={typingDots(typingLine.replace('...', '')).width}
                height={24}
                isInteractive
              />
            )}
          </Box>
          {/* Earlier and later messages: an arrow each, shown only when
              there is somewhere to go. The up arrow fetches what the panel
              does not hold yet. */}
          <Box flexDirection="row" columnGap={1}>
            {(hasOlder || canLoadEarlier) &&
              tap(
                'older',
                'Older messages',
                () => (hasOlder ? update($, back, n => n + page) : loadEarlier($, seat)),
                { icon: 'up' },
                Svg === undefined ? 'Older' : '',
              )}
            {skipped > 0 &&
              tap(
                'newer',
                'Newer messages',
                () => update($, back, n => Math.max(0, n - page)),
                { icon: 'down', tone: 'accent' },
                Svg === undefined ? 'Newer' : '',
              )}
          </Box>
        </Box>

        {answering > 0 && (
          <Box flexDirection="row" alignItems="center" columnGap={1}>
            <Text color="#5865f2" weight="semibold" size="footnote" wrap="truncate-end">
              Replying to {byId.get(answering)?.name ?? 'a message'}: {brief(tidy(byId.get(answering)?.text ?? ''))}
            </Text>
            {tap('cancel-reply', 'Cancel reply', () => cancelReply($, seat), { icon: 'x', tone: 'quiet' }, 'Cancel')}
          </Box>
        )}

        {rewriting > 0 && (
          <Box flexDirection="row" alignItems="center" columnGap={1}>
            <Text color="#5865f2" weight="semibold" size="footnote">
              Editing your message: change it and press send.
            </Text>
            {tap('cancel-edit', 'Cancel edit', () => cancelEdit($, seat), { icon: 'x', tone: 'quiet' }, 'Cancel')}
          </Box>
        )}

        {isPicking && (
          <Box flexDirection="column" marginTop="sm">
            {/* Emoji go into the message being typed. */}
            <Box flexDirection="row" flexWrap="wrap" columnGap={1}>
              {EMOJI.map((emoji, i) => tap(`emoji:${i}`, emoji, () => insert($, seat, emoji)))}
            </Box>
          </Box>
        )}

        {isGifing && (
          <Box flexDirection="column" marginTop="sm">
            <Input
              key="gif-q"
              placeholder="Search GIFs, then press one to send it"
              submitLabel="search"
              value={seat.gifQuery}
              onSubmit={value => findGifs($, seat, value)}
            />
            <Text dimColor size="footnote">
              {seat.gifState !== ''
                ? (GIF_SAYS[seat.gifState] ?? '')
                : seat.gifQuery === ''
                  ? `Popular now ${SEP} Powered by GIPHY`
                  : 'Powered by GIPHY'}
            </Text>
            {/* Room between the tiles, across and down, and around the grid. */}
            <Box flexDirection="row" flexWrap="wrap" columnGap={1} rowGap={1} marginTop="sm" marginBottom="sm">
              {Svg !== undefined &&
                gifTiles.map(one => (
                  <Button
                    key={`gif:${one.id}`}
                    plain
                    label="Send this GIF"
                    onPress={() => say($, seat, `:gif-${one.id}:`)}
                  >
                    <Svg source={one.drawn.svg} alt="A GIF" width={one.drawn.width} height={one.drawn.height} />
                  </Button>
                ))}
            </Box>
          </Box>
        )}

        {
          // The surface's own field (its width is the surface's, not the
          // mod's), then a row of tools: what to send on the left, this
          // person's own settings on the right.
          <Box flexDirection="column" marginTop="sm">
            <Box>
              <Input
                key={`say-${count}`}
                placeholder={current === '' ? 'Message #lobby' : `Message ${where}`}
                submitLabel="send"
                value={held}
                autoFocus
                onInput={value => {
                  void typed($, seat, value)
                }}
                onSubmit={async value => {
                  await say($, seat, value)
                  await $.ui.focus({ requestId: PANE, key: `say-${count + 1}` }).catch(() => {})
                }}
              />
            </Box>
            <Box flexDirection="row" justifyContent="space-between" alignItems="center" flexWrap="wrap" marginTop="sm">
              <Box flexDirection="row" alignItems="center" columnGap={1}>
                {tap(
                  'emoji',
                  isPicking ? 'Hide emoji' : 'Emoji',
                  async () => {
                    await update($, gifing, () => false)
                    await update($, picking, shown => !shown)
                  },
                  { icon: 'smile', tone: isPicking ? 'active' : 'plain' },
                  'Emoji',
                )}
                {Svg !== undefined &&
                  tap(
                    'gifs',
                    isGifing ? 'Hide GIFs' : 'Search GIFs',
                    () => toggleGifs($, seat),
                    { tone: isGifing ? 'active' : 'plain' },
                    'GIF',
                  )}
                {view.length > 0 &&
                  tap(
                    'clear',
                    'Clear this chat, for you only',
                    () => clearRoom($, seat),
                    { icon: 'trash', tone: 'quiet' },
                    'Clear',
                  )}
              </Box>
              {mineToo}
            </Box>
          </Box>
        }
      </Box>
    )
  })
}
