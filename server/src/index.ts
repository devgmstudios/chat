// vibechat lobby: one Durable Object holds the lobby, the private rooms and
// the private chats. Clients long-poll it (POST /poll), so a message reaches
// everyone the moment it is sent, and post with POST /send. Claude Code
// add-ons have HTTP only, no WebSocket, which is why the realtime channel is
// a held request.
import { DurableObject } from 'cloudflare:workers'

import { VOICE_PAGE } from './voice'

// GIPHY_KEY is a secret (GIF search is off without it). OWNER is the public
// id of the person who runs the lobby and appoints its moderators.
// BY_IP is Cloudflare's own rate limiter, counted per network before a
// request reaches the lobby at all.
type Limiter = { limit(options: { key: string }): Promise<{ success: boolean }> }
type Env = {
  LOBBY: DurableObjectNamespace<Lobby>
  GIPHY_KEY?: string
  OWNER?: string
  BY_IP?: Limiter
  // The plugin's GitHub repository ("owner/name"): where the newest version
  // is read from. LATEST, if set, is used instead.
  REPO?: string
  LATEST?: string
}

// A GIF as GIPHY describes it: the same picture at several sizes.
type Rendition = { url?: string; size?: string; width?: string; height?: string }
type GiphyGif = { id?: string; rating?: string; images?: Record<string, Rendition> }
type Gif = { id: string; w: number; h: number; data: string }

type Row = {
  id: number
  ts: number
  uid: string
  name: string
  text: string
  kind: string
  to_uid: string | null
  to_name: string | null
  room: string | null
  ref: number | null
}

// Bumped with every change to the lobby object. The Worker stamps each
// request with it, and an object still running older code ends itself, so
// the next request starts it on the new code. (Held polls otherwise keep an
// old object alive through a deploy.)
const VERSION = 16
// Until this moment the Worker turns requests away, so an object left on old
// code goes idle and restarts. Clients show "offline, retrying" meanwhile.
const PAUSED_UNTIL = 1797097279000
const HOLD_MS = 25_000 // how long a poll waits for news
const AWAY_MS = 45_000 // no poll for this long: the person has left
const BACKLOG = 200 // messages a newcomer is shown
const ROOM_BACKLOG = 100 // messages someone joining a room is shown
const KEPT = 5_000 // messages kept in all
const MAX_TEXT = 2000
const PAGE = 60 // older messages sent at a time
const MAX_TOPIC = 120
const MAX_VOICE = 8 // people in one voice room
const MAX_AVATAR = 60_000 // bytes of a picture, which the panel shrinks before it sends it
// Bytes of a GIF: what one of the panel's drawings can hold once it is text.
const MAX_GIF = 64_000
const GIF_HITS = 8 // GIFs one search shows
const GIFS_KEPT = 300 // GIFs kept here, so each is fetched from GIPHY once
const GIF_WAIT_MS = 1_200 // between one person's searches
const MAX_NAME = 24
const MAX_TITLE = 32
const MAX_ROOMS = 20 // rooms one person may be in
const TYPING_MS = 5_000 // how long "is typing" stands after a keystroke
const DAY_MS = 86_400_000
const MOODS = ['', 'free', 'busy', 'away'] as const
const BURST = 5 // messages allowed per BURST_MS, per person
const BURST_MS = 5_000
const TRIES = 8 // room codes one person may try per minute
// Limits that keep one person, one network or a flood from running up the
// lobby's use. A "network" is an IPv4 address, or an IPv6 /64. Whoever runs
// the lobby and its moderators are not held to the ones on writing.
const MAX_BODY = 120_000 // characters of one request
const DAY_BUDGET = 2_000_000 // requests the lobby answers in a day (UTC); past it, it rests until the next
const NET_PER_MIN = 900 // requests from one network in a minute
const WRITES_PER_NET = 60 // messages, reactions, edits and the like from one network in a minute
const WRITES_PER_MIN = 400 // the same from everyone together
const NEW_PER_NET = 20 // people never seen before, from one network in an hour
const NEW_PER_NET_DAY = 60 // and in a day
const NEW_PER_HOUR = 600 // people never seen before, from everywhere in an hour
const MAX_HERE = 500 // people present at once
const MAX_HERE_PER_NET = 25 // of them, from one network
const MAX_WAITING = 1_500 // polls held open at once
const MAX_WAITING_PER_NET = 40
const MAX_SOCKETS = 200 // voice connections at once
const MAX_SOCKETS_PER_NET = 4
const VOICE_BURST = 400 // messages one voice connection may send in ten seconds
const ROOMS_PER_NET = 6 // rooms made from one network in an hour
const MAX_ROOMS_ALL = 5_000 // rooms in all
const AVATARS_PER_HOUR = 10 // pictures one person may set in an hour
const GIPHY_PER_HOUR = 80 // calls to GIPHY in an hour, from everyone together
const GIF_CACHE_MS = 15 * 60_000 // how long a search's answer is used again
const MEMBER_DAYS = 90 // someone not seen for this long is forgotten
const KEEP_DAYS = 90 // how long any message is kept
const KEEP_CHOICES = [1, 7, 30, 90] // what a room may choose instead, in days
const MAX_MEMBERS = 50_000 // people remembered in all
const NET_BAN_MS = DAY_MS // how long a banned person's network is shut out with them
// What writes to the lobby's store, and so is counted.
const WRITES = [
  '/send',
  '/react',
  '/edit',
  '/delete',
  '/profile',
  '/avatar',
  '/room/create',
  '/room/join',
  '/room/leave',
  '/room/topic',
  '/room/pin',
  '/room/keep',
  '/dms',
]
// No 0/O, 1/I/L or U: a code read aloud or retyped stays unambiguous.
const CODE_LETTERS = 'ABCDEFGHJKMNPQRSTVWXYZ23456789'
const CODE_LENGTH = 8
const PATHS = [
  '/poll',
  '/send',
  '/leave',
  '/mood',
  '/typing',
  '/room/create',
  '/room/join',
  '/room/leave',
  '/react',
  '/edit',
  '/delete',
  '/profile',
  '/history',
  '/room/topic',
  '/room/pin',
  '/room/keep',
  '/dms',
  '/voice/ws',
  '/voice/control',
  '/avatar',
  '/avatars',
  '/gifs',
  '/gif',
  '/mod',
  '/ban',
]

const json = (body: unknown, status = 200, more: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      ...more,
    },
  })

// The network a request came from: an IPv4 address whole, an IPv6 one by
// its first half (a /64), which is what one home or one office is given.
const netOf = (ip: string) => {
  if (!ip.includes(':')) return ip
  const [head = '', tail = ''] = ip.toLowerCase().split('::')
  const front = head === '' ? [] : head.split(':')
  const back = tail === '' ? [] : tail.split(':')
  const whole = ip.includes('::')
    ? [...front, ...new Array<string>(Math.max(0, 8 - front.length - back.length)).fill('0'), ...back]
    : front

  return whole.slice(0, 4).join(':')
}

// Counts what happened over a stretch of time, by key.
class Tally {
  private marks = new Map<string, number[]>()
  private readonly ms: number

  constructor(ms: number) {
    this.ms = ms
  }

  count(key: string, now: number) {
    const kept = (this.marks.get(key) ?? []).filter(at => now - at < this.ms)
    if (kept.length === 0) this.marks.delete(key)
    else this.marks.set(key, kept)

    return kept.length
  }

  // Whether one more is within the limit; counted if it is.
  hit(key: string, limit: number, now: number) {
    if (this.count(key, now) >= limit) return false
    this.marks.set(key, [...(this.marks.get(key) ?? []), now])

    return true
  }

  sweep(now: number) {
    for (const key of [...this.marks.keys()]) this.count(key, now)
  }
}

// Control characters out, whitespace runs to one space, cut to length.
const clean = (value: unknown, max: number, keepNewlines = false) => {
  if (typeof value !== 'string') return ''
  const stripped = value.replace(
    keepNewlines ? /[\u0000-\u0009\u000b-\u001f\u007f]/g : /[\u0000-\u001f\u007f]/g,
    ' ',
  )
  const tidy = keepNewlines
    ? stripped.replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n')
    : stripped.replace(/\s+/g, ' ')

  return tidy.trim().slice(0, max)
}

const isUid = (value: unknown): value is string =>
  typeof value === 'string' && /^[a-z0-9-]{8,64}$/i.test(value)

const asCode = (value: unknown) =>
  typeof value === 'string' ? value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 16) : ''

const newCode = () => {
  const bytes = crypto.getRandomValues(new Uint8Array(CODE_LENGTH))

  return [...bytes].map(byte => CODE_LETTERS[byte % CODE_LETTERS.length]).join('')
}

// A person's public id: steady for their uid, and not the uid itself, which
// only they hold and which is what says a message is theirs.
const pidOf = (uid: string) => {
  let a = 0x811c9dc5
  let b = 0x1b873593
  for (const letter of uid) {
    const code = letter.charCodeAt(0)
    a = Math.imul(a ^ code, 0x01000193)
    b = Math.imul(b ^ code, 0x85ebca6b) ^ (b >>> 13)
  }
  const part = (n: number) => (n >>> 0).toString(16).padStart(8, '0')

  return part(a) + part(b)
}

// The small copy of a GIF to keep: the best of GIPHY's small sizes that fits
// in one of the panel's drawings.
const smallOf = (gif: GiphyGif) => {
  for (const kind of ['fixed_height_small', 'fixed_width_small', 'preview_gif']) {
    const one = gif.images?.[kind]
    const size = Number(one?.size)
    if (
      typeof one?.url === 'string' &&
      /^https:\/\/[a-z0-9-]+\.giphy\.com\//.test(one.url) &&
      size > 0 &&
      size <= MAX_GIF
    ) {
      return { url: one.url, w: Number(one.width) || 100, h: Number(one.height) || 100 }
    }
  }

  return undefined
}

// What a person may read: the lobby, the rooms they are in, and private
// messages to or from them. Takes the uid three times.
const VISIBLE =
  '(room IS NULL OR room IN (SELECT code FROM room_members WHERE uid = ?)) AND (to_uid IS NULL OR to_uid = ? OR uid = ?)'

export class Lobby extends DurableObject<Env> {
  private waiters = new Set<() => void>()
  private people = new Map<
    string,
    {
      name: string
      seenAt: number
      mood: string
      github: string
      site: string
      bio: string
      tz: number | null
      av: number // which picture they have: 0 for none, else when it was set
      noDm: boolean // they turned private messages off
    }
  >()
  // Who is in each voice room, by the socket that introduces them.
  // `ticket` ties a voice page to the chat panel that opened it, so the panel
  // can show the call and mute or leave it without the page being looked at.
  private voices = new Map<
    WebSocket,
    { room: string; id: string; name: string; ticket: string; isMuted: boolean; isSpeaking: boolean }
  >()
  private isWaking = false
  // Who is writing now, and where: the lobby, a room, or to one person.
  private typing = new Map<string, { until: number; toUid: string | null; room: string | null }>()
  private sends = new Map<string, number[]>()
  private tries = new Map<string, number[]>()
  private gifAsks = new Map<string, number>() // when each person last searched GIFs
  private byNet = new Tally(60_000) // requests, by network
  private writesBy = new Tally(60_000) // writes, by network and ('*') in all
  private newBy = new Tally(3_600_000) // people never seen before, by network and in all
  private newDay = new Tally(DAY_MS)
  private roomsBy = new Tally(3_600_000)
  private avatarsBy = new Tally(3_600_000)
  private giphy = new Tally(3_600_000) // calls to GIPHY
  private nets = new Map<string, string>() // the network each person here is on
  private held = new Map<string, number>() // polls held open, by network
  private sockets = new Map<WebSocket, { net: string; marks: number[] }>() // voice connections
  private gifCache = new Map<string, { at: number; ids: string[] }>() // searches lately answered
  private banned = new Set<string>() // the uids shut out
  private bannedNets = new Map<string, number>() // their networks, and until when
  private day = 0 // the UTC day being counted
  private spent = 0 // requests answered in it
  private sweptAt = 0
  private prunedAt = 0
  private latest = '' // the plugin's newest version, as its repository says
  private latestAt = 0 // when that was last looked up

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env)
    const sql = ctx.storage.sql
    sql.exec(
      `CREATE TABLE IF NOT EXISTS messages (
         id INTEGER PRIMARY KEY AUTOINCREMENT,
         ts INTEGER NOT NULL,
         uid TEXT NOT NULL,
         name TEXT NOT NULL,
         text TEXT NOT NULL,
         kind TEXT NOT NULL
       )`,
    )
    // Everyone who has been here, so a private message finds them later too.
    sql.exec(
      `CREATE TABLE IF NOT EXISTS members (
         pid TEXT PRIMARY KEY,
         uid TEXT NOT NULL,
         name TEXT NOT NULL
       )`,
    )
    sql.exec(
      `CREATE TABLE IF NOT EXISTS rooms (
         code TEXT PRIMARY KEY,
         title TEXT NOT NULL,
         owner_uid TEXT NOT NULL,
         created_at INTEGER NOT NULL
       )`,
    )
    sql.exec(
      `CREATE TABLE IF NOT EXISTS room_members (
         code TEXT NOT NULL,
         uid TEXT NOT NULL,
         PRIMARY KEY (code, uid)
       )`,
    )
    // GIFs people sent or were shown, so each is fetched from GIPHY once.
    sql.exec(
      `CREATE TABLE IF NOT EXISTS gifs (
         id TEXT PRIMARY KEY,
         data TEXT NOT NULL,
         w INTEGER NOT NULL,
         h INTEGER NOT NULL,
         at INTEGER NOT NULL
       )`,
    )
    // The moderators the owner appointed, by public id.
    sql.exec('CREATE TABLE IF NOT EXISTS mods (pid TEXT PRIMARY KEY)')
    // Who is shut out, and (for a day) the network they were on.
    sql.exec(
      'CREATE TABLE IF NOT EXISTS bans (uid TEXT PRIMARY KEY, pid TEXT NOT NULL, name TEXT NOT NULL, net TEXT, at INTEGER NOT NULL)',
    )
    // Small facts kept across restarts: the day's count of requests.
    sql.exec('CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)')
    // Columns added since the first version.
    for (const column of [
      'messages ADD COLUMN to_uid TEXT',
      'messages ADD COLUMN to_name TEXT',
      'messages ADD COLUMN room TEXT',
      'members ADD COLUMN last_seen INTEGER',
      'messages ADD COLUMN ref INTEGER',
      'members ADD COLUMN github TEXT',
      'members ADD COLUMN site TEXT',
      'members ADD COLUMN bio TEXT',
      'members ADD COLUMN tz INTEGER',
      'members ADD COLUMN avatar TEXT',
      'members ADD COLUMN avatar_v INTEGER',
      'rooms ADD COLUMN topic TEXT',
      'rooms ADD COLUMN pin INTEGER',
      'rooms ADD COLUMN keep INTEGER',
      'members ADD COLUMN no_dm INTEGER',
    ]) {
      try {
        sql.exec(`ALTER TABLE ${column}`)
      } catch {
        // The column is there already.
      }
    }
    this.loadBans()
    const kept = sql.exec<{ value: string }>("SELECT value FROM meta WHERE key = 'spent'").toArray()[0]
    const [day, spent] = (kept?.value ?? '').split(':').map(Number)
    if (day === Math.floor(Date.now() / DAY_MS) && Number.isFinite(spent)) {
      this.day = day
      this.spent = spent ?? 0
    }
  }

  private loadBans() {
    this.banned.clear()
    this.bannedNets.clear()
    for (const row of this.ctx.storage.sql
      .exec<{ uid: string; net: string | null; at: number }>('SELECT uid, net, at FROM bans')
      .toArray()) {
      this.banned.add(row.uid)
      if (row.net !== null && row.net !== '') this.bannedNets.set(row.net, row.at + NET_BAN_MS)
    }
  }

  // Counts a request against the day's budget. Answers 0 while there is
  // budget left, else the moment the lobby answers again: the next UTC day.
  private spend(now: number) {
    const day = Math.floor(now / DAY_MS)
    if (day !== this.day) {
      this.day = day
      this.spent = 0
    }
    this.spent += 1
    if (this.spent % 5_000 === 0) {
      this.ctx.storage.sql.exec(
        "INSERT OR REPLACE INTO meta (key, value) VALUES ('spent', ?)",
        `${day}:${this.spent}`,
      )
    }

    return this.spent > DAY_BUDGET ? (day + 1) * DAY_MS : 0
  }

  // Takes whoever has not polled for a while off the list of who is here.
  private expire(now: number) {
    let hasChanged = false
    for (const [id, person] of this.people) {
      if (now - person.seenAt > AWAY_MS) {
        this.people.delete(id)
        this.sends.delete(id)
        this.typing.delete(id)
        this.nets.delete(id)
        hasChanged = true
      }
    }

    return hasChanged
  }

  // Whether someone not here now may come in: there is room, their network
  // has not brought too many, and (if they were never seen before) not too
  // many new people have come from it or from everywhere lately. This is
  // what makes the limits on one person hold: a script cannot get around
  // them by being a new person each time.
  private admit(uid: string, net: string, now: number) {
    if (this.isStaff(uid)) return undefined
    if (this.expire(now)) this.wake()
    if (this.people.size >= MAX_HERE) return json({ error: 'the lobby is full right now' }, 503)
    let fromNet = 0
    for (const one of this.nets.values()) if (one === net) fromNet += 1
    if (fromNet >= MAX_HERE_PER_NET) {
      return json({ error: 'too many people from your network are here' }, 429)
    }
    if (this.memberOf(pidOf(uid)) !== undefined) return undefined
    if (
      this.newBy.count(net, now) >= NEW_PER_NET ||
      this.newDay.count(net, now) >= NEW_PER_NET_DAY ||
      this.newBy.count('*', now) >= NEW_PER_HOUR
    ) {
      return json({ error: 'too many new people right now, try again later' }, 429)
    }
    this.newBy.hit(net, NEW_PER_NET, now)
    this.newDay.hit(net, NEW_PER_NET_DAY, now)
    this.newBy.hit('*', NEW_PER_HOUR, now)

    return undefined
  }

  // Looks up the plugin's newest version, at most every half hour: the
  // `version` in the plugin.json of its GitHub repository. Panels that are
  // behind then tell their people an update is out.
  private async learnLatest(now: number) {
    if (now - this.latestAt < 30 * 60_000) return
    this.latestAt = now
    let found = this.env.LATEST ?? ''
    const repo = this.env.REPO ?? ''
    if (found === '' && /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo)) {
      try {
        const got = await fetch(
          `https://raw.githubusercontent.com/${repo}/HEAD/.claude-plugin/plugin.json`,
          { headers: { 'user-agent': 'vibechat-lobby' } },
        )
        const version = got.ok ? ((await got.json()) as { version?: unknown }).version : undefined
        if (typeof version === 'string') found = version
      } catch {
        // Asked again in half an hour.
      }
    }
    if (/^\d+\.\d+\.\d+$/.test(found) && found !== this.latest) {
      this.latest = found
      this.wake()
    }
  }

  // Housekeeping, at most once a minute: counts that ran out are dropped,
  // and once an hour people long gone and rooms nobody is in are forgotten.
  private sweep(now: number) {
    if (now - this.sweptAt < 60_000) return
    this.sweptAt = now
    for (const one of [this.byNet, this.writesBy, this.newBy, this.newDay, this.roomsBy, this.avatarsBy, this.giphy]) {
      one.sweep(now)
    }
    for (const [who, at] of this.gifAsks) if (now - at > 60_000) this.gifAsks.delete(who)
    for (const who of [...this.nets.keys()]) if (!this.people.has(who)) this.nets.delete(who)
    for (const [key, one] of this.gifCache) if (now - one.at > GIF_CACHE_MS) this.gifCache.delete(key)
    for (const [net, until] of this.bannedNets) if (until <= now) this.bannedNets.delete(net)
    void this.learnLatest(now)
    if (now - this.prunedAt < 3_600_000) return
    this.prunedAt = now
    const sql = this.ctx.storage.sql
    const owner = this.env.OWNER ?? ''
    sql.exec(
      'DELETE FROM members WHERE last_seen < ? AND pid != ? AND pid NOT IN (SELECT pid FROM mods)',
      now - MEMBER_DAYS * DAY_MS,
      owner,
    )
    sql.exec(
      'DELETE FROM members WHERE pid != ? AND pid NOT IN (SELECT pid FROM mods) AND pid NOT IN (SELECT pid FROM members ORDER BY last_seen DESC LIMIT ?)',
      owner,
      MAX_MEMBERS,
    )
    sql.exec('DELETE FROM rooms WHERE code NOT IN (SELECT code FROM room_members)')
    this.prune(now)
  }

  async fetch(request: Request): Promise<Response> {
    if (Number(request.headers.get('x-vibechat-version')) > VERSION) {
      // Newer code is deployed: end this object so the next request gets it.
      this.ctx.abort('newer code is deployed')
    }
    const now = Date.now()
    // The day's budget first: past it the lobby answers nothing more until
    // tomorrow, and says until when, so the Worker stops asking.
    const rest = this.spend(now)
    if (rest > 0) {
      return json({ error: 'the lobby is resting until tomorrow' }, 503, { 'x-vibechat-rest': String(rest) })
    }
    this.sweep(now)
    const net = request.headers.get('x-vibechat-net') ?? 'local'
    if (!this.byNet.hit(net, NET_PER_MIN, now)) return json({ error: 'slow down' }, 429)

    if (request.headers.get('upgrade')?.toLowerCase() === 'websocket') {
      if ((this.bannedNets.get(net) ?? 0) > now) return json({ error: 'banned' }, 403)

      return this.voice(net)
    }
    if (request.method !== 'POST') return json({ error: 'POST only' }, 405)

    let body: Record<string, unknown>
    try {
      const raw = await request.text()
      if (raw.length > MAX_BODY) return json({ error: 'too large' }, 413)
      const parsed: unknown = JSON.parse(raw)
      if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) throw new Error('not an object')
      body = parsed as Record<string, unknown>
    } catch {
      return json({ error: 'body must be JSON' }, 400)
    }

    const uid = body.uid
    const name = clean(body.name, MAX_NAME)
    if (!isUid(uid) || name === '') {
      return json({ error: 'uid and name are required' }, 400)
    }

    const path = new URL(request.url).pathname
    const isStaff = this.isStaff(uid)
    // Someone shut out, or (for a day) anyone on the network they were on.
    if (this.banned.has(uid) || (!isStaff && (this.bannedNets.get(net) ?? 0) > now)) {
      return json({ error: 'banned' }, 403)
    }
    if (!this.people.has(uid) && path !== '/leave') {
      const refusal = this.admit(uid, net, now)
      if (refusal !== undefined) return refusal
    }
    if (path !== '/leave') this.nets.set(uid, net)
    if (!isStaff && WRITES.includes(path)) {
      if (!this.writesBy.hit(net, WRITES_PER_NET, now)) return json({ error: 'slow down' }, 429)
      if (!this.writesBy.hit('*', WRITES_PER_MIN, now)) {
        return json({ error: 'the lobby is busy, try again in a moment' }, 429)
      }
    }

    if (path === '/poll') return this.poll(uid, name, Number(body.since) || 0, body.ticket, net)
    if (path === '/ban') return this.setBan(uid, name, body.id, body.off === true)
    if (path === '/voice/control') return this.control(uid, name, body.ticket, body.action)
    if (path === '/avatar') return this.setAvatar(uid, name, body.png, body.github === true)
    if (path === '/avatars') return this.avatars(uid, name, body.ids)
    if (path === '/gifs') return this.findGifs(uid, name, body.q)
    if (path === '/gif') return this.gifsById(uid, name, body.ids)
    if (path === '/mod') return this.setMod(uid, name, body.id, body.off === true)
    if (path === '/send') return this.send(uid, name, body.text, body.to, body.room, body.reply)
    if (path === '/leave') return this.leave(uid)
    if (path === '/mood') return this.mood(uid, name, body.mood)
    if (path === '/typing') return this.types(uid, name, body.to, body.room)
    if (path === '/room/create') return this.createRoom(uid, name, body.title, net)
    if (path === '/room/join') return this.joinRoom(uid, name, body.code)
    if (path === '/room/leave') return this.leaveRoom(uid, name, body.code)
    if (path === '/react') return this.react(uid, name, body.id, body.emoji, body.off)
    if (path === '/edit') return this.edit(uid, name, body.id, body.text)
    if (path === '/delete') return this.remove(uid, name, body.id)
    if (path === '/profile') return this.profile(uid, name, body.github, body.site, body.bio, body.tz)
    if (path === '/history') return this.history(uid, name, body.before, body.to, body.room)
    if (path === '/room/topic') return this.setTopic(uid, name, body.code, body.topic)
    if (path === '/room/pin') return this.setPin(uid, name, body.code, body.id)
    if (path === '/room/keep') return this.setKeep(uid, name, body.code, body.days)
    if (path === '/dms') return this.setDms(uid, name, body.on !== false)

    return json({ error: 'not found' }, 404)
  }

  private async poll(uid: string, name: string, since: number, ticket: unknown, net: string) {
    this.touch(uid, name)

    let rows = this.after(since, uid)
    if (rows.length === 0) {
      // Only so many polls are held open at once, in all and for a network.
      const mine = this.held.get(net) ?? 0
      if (this.waiters.size >= MAX_WAITING || mine >= MAX_WAITING_PER_NET) {
        return json({ error: 'the lobby is busy, try again in a moment' }, 503)
      }
      this.held.set(net, mine + 1)
      try {
        await this.news()
      } finally {
        const left = (this.held.get(net) ?? 1) - 1
        if (left <= 0) this.held.delete(net)
        else this.held.set(net, left)
      }
      // Someone who left while waiting stays gone.
      if (!this.people.has(uid)) return json({ cursor: since, messages: [], people: [] })
      this.touch(uid, name)
      rows = this.after(since, uid)
    }

    return json({
      cursor: rows.length > 0 ? rows[rows.length - 1]!.id : this.clamp(since),
      messages: rows.map(row => this.shape(row, uid)),
      you: { id: pidOf(uid), name },
      people: this.present(),
      typing: this.writing(uid),
      rooms: this.roomsOf(uid),
      stats: this.stats(),
      voice: this.inVoice(uid),
      call: this.callOf(ticket),
      staff: this.staff(),
      ...(this.latest === '' ? {} : { latest: this.latest }),
      // Who is shut out, for those who can let them back in.
      ...(this.isStaff(uid) ? { bans: this.bans() } : {}),
    })
  }

  private shape(row: Row, uid: string) {
    return {
      id: row.id,
      ts: row.ts,
      name: row.name,
      text: row.text,
      kind: row.kind,
      isMine: row.uid === uid,
      from: pidOf(row.uid),
      ...(row.to_uid === null ? {} : { to: pidOf(row.to_uid), toName: row.to_name ?? '' }),
      ...(row.room === null ? {} : { room: row.room }),
      ...(row.ref === null || row.ref === undefined ? {} : { ref: row.ref }),
    }
  }

  private send(
    uid: string,
    name: string,
    raw: unknown,
    to: unknown,
    room: unknown,
    reply: unknown,
  ) {
    const text = clean(raw, MAX_TEXT, true)
    if (text === '') return json({ error: 'text is required' }, 400)

    const now = Date.now()
    const recent = (this.sends.get(uid) ?? []).filter(at => now - at < BURST_MS)
    if (recent.length >= BURST) return json({ error: 'slow down' }, 429)
    this.sends.set(uid, [...recent, now])

    this.touch(uid, name)
    this.typing.delete(uid)

    // A reply points at the message it answers, if this person can read it.
    const answered = Number(reply)
    const ref =
      Number.isInteger(answered) &&
      this.ctx.storage.sql
        .exec(`SELECT 1 FROM messages WHERE id = ? AND kind = 'say' AND ${VISIBLE}`, answered, uid, uid, uid)
        .toArray().length > 0
        ? answered
        : null

    // To a private room: only its members are ever sent it.
    const code = asCode(room)
    if (code !== '') {
      if (!this.isMember(code, uid)) return json({ error: 'not in that room' }, 403)
      this.add(uid, name, text, 'say', null, null, code, ref)

      return json({ ok: true })
    }

    if (to === undefined || to === null || to === '') {
      this.add(uid, name, text, 'say', null, null, null, ref)

      return json({ ok: true })
    }

    // For one person: only the two of them are ever sent it.
    const member = this.memberOf(to)
    if (member === undefined) return json({ error: 'nobody by that id' }, 404)
    // Private messages are off for whoever turned them off, both ways.
    if (
      member.uid !== uid &&
      this.ctx.storage.sql
        .exec('SELECT 1 FROM members WHERE uid IN (?, ?) AND no_dm = 1', member.uid, uid)
        .toArray().length > 0
    ) {
      return json({ error: 'private messages are turned off for one of you' }, 403)
    }
    this.add(uid, name, text, 'say', member.uid, member.name, null, ref)

    return json({ ok: true })
  }

  // An emoji put on a message, or taken off again. It is kept as a row of
  // its own that points at the message, and goes wherever the message went.
  private react(uid: string, name: string, rawId: unknown, rawEmoji: unknown, off: unknown) {
    this.touch(uid, name)
    const emoji = [...clean(rawEmoji, 16)].slice(0, 4).join('')
    const id = Number(rawId)
    if (emoji === '' || !Number.isInteger(id)) {
      return json({ error: 'a message and an emoji are required' }, 400)
    }
    // Only a message this person can read.
    const target = this.ctx.storage.sql
      .exec<Row>(`SELECT * FROM messages WHERE id = ? AND kind = 'say' AND ${VISIBLE}`, id, uid, uid, uid)
      .toArray()[0]
    if (target === undefined) return json({ error: 'no such message' }, 404)
    // In a private chat, it is for the other of the two.
    const isMine = target.uid === uid
    const otherUid = target.to_uid === null ? null : isMine ? target.to_uid : target.uid
    const otherName = target.to_uid === null ? null : isMine ? target.to_name : target.name
    this.add(uid, name, emoji, off === true ? 'unreact' : 'react', otherUid, otherName, target.room, id)

    return json({ ok: true })
  }

  // A message of this person's own, by id; nobody else's.
  private own(uid: string, rawId: unknown) {
    const id = Number(rawId)

    return Number.isInteger(id)
      ? this.ctx.storage.sql
          .exec<Row>("SELECT * FROM messages WHERE id = ? AND uid = ? AND kind = 'say'", id, uid)
          .toArray()[0]
      : undefined
  }

  // Rewrites a message of this person's own. The stored message changes, so
  // whoever joins later reads the new words, and a row that says so goes to
  // everyone who has the old ones on screen.
  private edit(uid: string, name: string, rawId: unknown, raw: unknown) {
    this.touch(uid, name)
    const text = clean(raw, MAX_TEXT, true)
    const target = this.own(uid, rawId)
    if (text === '') return json({ error: 'text is required' }, 400)
    if (target === undefined) return json({ error: 'no such message of yours' }, 404)
    this.ctx.storage.sql.exec('UPDATE messages SET text = ? WHERE id = ?', text, target.id)
    this.add(uid, name, text, 'edit', target.to_uid, target.to_name, target.room, target.id)

    return json({ ok: true })
  }

  // Deletes a message of this person's own, and what hung on it (its emoji,
  // its edits), from the server; a row that says so takes it off every
  // screen it is on.
  // Takes a message back: its author always, and the owner or a moderator
  // any message everyone in the lobby or in a room of theirs can read (never
  // a private one).
  private remove(uid: string, name: string, rawId: unknown) {
    this.touch(uid, name)
    const id = Number(rawId)
    const target =
      this.own(uid, rawId) ??
      (Number.isInteger(id) && this.isStaff(uid)
        ? this.ctx.storage.sql
            .exec<Row>(
              `SELECT * FROM messages WHERE id = ? AND kind = 'say' AND to_uid IS NULL AND ${VISIBLE}`,
              id,
              uid,
              uid,
              uid,
            )
            .toArray()[0]
        : undefined)
    if (target === undefined) return json({ error: 'no such message of yours' }, 404)
    this.ctx.storage.sql.exec(
      "DELETE FROM messages WHERE id = ? OR (ref = ? AND kind IN ('react', 'unreact', 'edit'))",
      target.id,
      target.id,
    )
    this.add(uid, name, '', 'delete', target.to_uid, target.to_name, target.room, target.id)

    return json({ ok: true })
  }

  // Who runs the lobby and who helps: public ids, so every panel can mark
  // them and offer them what they may do.
  private staff() {
    return {
      owner: this.env.OWNER ?? '',
      mods: this.ctx.storage.sql
        .exec<{ pid: string }>('SELECT pid FROM mods')
        .toArray()
        .map(row => row.pid),
    }
  }

  private isStaff(uid: string) {
    const pid = pidOf(uid)

    return (
      (this.env.OWNER !== undefined && this.env.OWNER !== '' && pid === this.env.OWNER) ||
      this.ctx.storage.sql.exec('SELECT 1 FROM mods WHERE pid = ?', pid).toArray().length > 0
    )
  }

  // The owner makes someone a moderator, or takes that back.
  private setMod(uid: string, name: string, rawId: unknown, isOff: boolean) {
    this.touch(uid, name)
    const owner = this.env.OWNER ?? ''
    if (owner === '' || pidOf(uid) !== owner) {
      return json({ error: 'only the owner appoints moderators' }, 403)
    }
    if (rawId === owner || this.memberOf(rawId) === undefined) {
      return json({ error: 'no such person' }, 404)
    }
    this.ctx.storage.sql.exec(
      isOff ? 'DELETE FROM mods WHERE pid = ?' : 'INSERT OR IGNORE INTO mods (pid) VALUES (?)',
      rawId as string,
    )
    this.wake()

    return json({ ok: true, staff: this.staff() })
  }

  private bans() {
    return this.ctx.storage.sql
      .exec<{ pid: string; name: string }>('SELECT pid, name FROM bans ORDER BY at DESC LIMIT 100')
      .toArray()
      .map(row => ({ id: row.pid, name: row.name }))
  }

  // Whoever runs the lobby, or a moderator, shuts someone out or lets them
  // back in. Shut out: they are gone from the lobby at once, what they said
  // where everyone could read it is deleted, their id is refused from then
  // on, and so, for a day, is the network they were on (so that coming back
  // under a new id does not work). Only the owner can shut out a moderator.
  private setBan(uid: string, name: string, rawId: unknown, isOff: boolean) {
    this.touch(uid, name)
    if (!this.isStaff(uid)) return json({ error: 'only moderators can do that' }, 403)
    const sql = this.ctx.storage.sql
    const owner = this.env.OWNER ?? ''
    if (isOff) {
      if (typeof rawId !== 'string') return json({ error: 'no such person' }, 404)
      sql.exec('DELETE FROM bans WHERE pid = ?', rawId)
      this.loadBans()
      this.wake()

      return json({ ok: true, bans: this.bans() })
    }
    const target = this.memberOf(rawId)
    if (typeof rawId !== 'string' || target === undefined || rawId === owner || target.uid === uid) {
      return json({ error: 'no such person' }, 404)
    }
    const isMod = sql.exec('SELECT 1 FROM mods WHERE pid = ?', rawId).toArray().length > 0
    if (isMod && pidOf(uid) !== owner) return json({ error: 'only the owner can ban a moderator' }, 403)
    sql.exec('DELETE FROM mods WHERE pid = ?', rawId)
    // Their network too, unless the owner or a moderator is on it.
    const theirs = this.nets.get(target.uid)
    const isShared =
      theirs === undefined ||
      theirs === 'local' ||
      [...this.nets].some(([who, one]) => one === theirs && who !== target.uid && this.isStaff(who))
    sql.exec(
      'INSERT OR REPLACE INTO bans (uid, pid, name, net, at) VALUES (?, ?, ?, ?, ?)',
      target.uid,
      rawId,
      target.name,
      isShared ? null : theirs,
      Date.now(),
    )
    this.loadBans()
    this.people.delete(target.uid)
    this.nets.delete(target.uid)
    this.typing.delete(target.uid)
    const said = sql
      .exec<Row>(
        "SELECT * FROM messages WHERE uid = ? AND kind = 'say' AND to_uid IS NULL ORDER BY id DESC LIMIT 60",
        target.uid,
      )
      .toArray()
    sql.exec('DELETE FROM messages WHERE uid = ? AND to_uid IS NULL', target.uid)
    for (const row of said) this.add(uid, name, '', 'delete', null, null, row.room, row.id)
    this.wake()

    return json({ ok: true, bans: this.bans() })
  }

  // Keeps a small copy of a GIF, fetched from GIPHY once: only a real GIF
  // (or WebP) of a size one of the panel's drawings can hold, and only one
  // GIPHY rates for everyone.
  private async keepGif(gif: GiphyGif): Promise<Gif | undefined> {
    const id = gif.id
    if (typeof id !== 'string' || !/^[A-Za-z0-9]{4,40}$/.test(id)) return undefined
    const sql = this.ctx.storage.sql
    const held = sql
      .exec<{ data: string; w: number; h: number }>('SELECT data, w, h FROM gifs WHERE id = ?', id)
      .toArray()[0]
    if (held !== undefined) return { id, ...held }
    if (gif.rating !== undefined && gif.rating !== 'g' && gif.rating !== 'pg') return undefined
    const small = smallOf(gif)
    if (small === undefined) return undefined
    try {
      const got = await fetch(small.url, { headers: { accept: 'image/gif' } })
      const bytes = new Uint8Array(await got.arrayBuffer())
      if (!got.ok || bytes.length < 16 || bytes.length > MAX_GIF) return undefined
      const head = String.fromCharCode(...bytes.slice(0, 12))
      const kind = head.startsWith('GIF8')
        ? 'gif'
        : head.startsWith('RIFF') && head.slice(8) === 'WEBP'
          ? 'webp'
          : ''
      if (kind === '') return undefined
      let text = ''
      for (const byte of bytes) text += String.fromCharCode(byte)
      const data = `data:image/${kind};base64,${btoa(text)}`
      sql.exec(
        'INSERT OR REPLACE INTO gifs (id, data, w, h, at) VALUES (?, ?, ?, ?, ?)',
        id,
        data,
        small.w,
        small.h,
        Date.now(),
      )

      return { id, w: small.w, h: small.h, data }
    } catch {
      return undefined
    }
  }

  private trimGifs() {
    this.ctx.storage.sql.exec(
      'DELETE FROM gifs WHERE id NOT IN (SELECT id FROM gifs ORDER BY at DESC LIMIT ?)',
      GIFS_KEPT,
    )
  }

  // GIFs for the picker: what GIPHY finds for the words, or what is popular
  // there now when there are none. The key stays here; panels never hold it.
  private async findGifs(uid: string, name: string, rawQuery: unknown) {
    this.touch(uid, name)
    const key = this.env.GIPHY_KEY ?? ''
    if (key === '') return json({ error: 'GIFs are not set up on this lobby' }, 503)
    const now = Date.now()
    if (now - (this.gifAsks.get(uid) ?? 0) < GIF_WAIT_MS) return json({ error: 'slow down' }, 429)
    this.gifAsks.set(uid, now)

    const query = clean(rawQuery, 60).toLowerCase()
    // The same search lately: answered from what is kept, GIPHY not asked.
    const lately = this.gifCache.get(query)
    if (lately !== undefined && now - lately.at < GIF_CACHE_MS) {
      const again = (await Promise.all(lately.ids.map(id => this.keepGif({ id })))).filter(
        (one): one is Gif => one !== undefined,
      )
      if (again.length > 0) return json({ gifs: again })
    }
    // GIPHY allows a key only so many calls an hour, whoever makes them.
    if (!this.giphy.hit('*', GIPHY_PER_HOUR, now)) return json({ error: 'slow down' }, 429)
    const ask =
      `https://api.giphy.com/v1/gifs/${query === '' ? 'trending' : 'search'}` +
      `?api_key=${encodeURIComponent(key)}&limit=25&rating=pg` +
      (query === '' ? '' : `&q=${encodeURIComponent(query)}`)
    let found: GiphyGif[]
    try {
      const got = await fetch(ask)
      if (!got.ok) return json({ error: `GIPHY answered ${got.status}` }, 502)
      found = ((await got.json()) as { data?: GiphyGif[] }).data ?? []
    } catch {
      return json({ error: 'GIPHY could not be reached' }, 502)
    }
    const kept: Gif[] = []
    // A few at a time, in GIPHY's order, until there are enough to show.
    for (let from = 0; from < found.length && kept.length < GIF_HITS; from += GIF_HITS) {
      const batch = await Promise.all(found.slice(from, from + GIF_HITS).map(gif => this.keepGif(gif)))
      for (const one of batch) {
        if (one !== undefined && kept.length < GIF_HITS) kept.push(one)
      }
    }
    this.trimGifs()
    this.gifCache.set(query, { at: now, ids: kept.map(one => one.id) })
    if (this.gifCache.size > 200) {
      const oldest = this.gifCache.keys().next().value
      if (oldest !== undefined) this.gifCache.delete(oldest)
    }

    return json({ gifs: kept })
  }

  // The GIFs in the messages a panel holds, by GIPHY id: from what is kept
  // here, or fetched from GIPHY where it is not.
  private async gifsById(uid: string, name: string, rawIds: unknown) {
    this.touch(uid, name)
    const key = this.env.GIPHY_KEY ?? ''
    const ids = Array.isArray(rawIds)
      ? [...new Set(rawIds.filter((one): one is string => typeof one === 'string' && /^[A-Za-z0-9]{4,40}$/.test(one)))].slice(0, 6)
      : []
    const found: Record<string, { w: number; h: number; data: string }> = {}
    await Promise.all(
      ids.map(async id => {
        let gif = await this.keepGif({ id })
        if (gif === undefined && key !== '' && this.giphy.hit('*', GIPHY_PER_HOUR, Date.now())) {
          try {
            const got = await fetch(
              `https://api.giphy.com/v1/gifs/${id}?api_key=${encodeURIComponent(key)}`,
            )
            const one = got.ok ? ((await got.json()) as { data?: GiphyGif }).data : undefined
            if (one !== undefined && one.id === id) gif = await this.keepGif(one)
          } catch {
            // Left out: the panel shows it as a GIF that could not be loaded.
          }
        }
        if (gif !== undefined) found[id] = { w: gif.w, h: gif.h, data: gif.data }
      }),
    )

    return json({ gifs: found })
  }

  // A person's picture: a small image the panel already shrank, or their
  // GitHub picture, which is fetched here once so that no panel ever calls
  // out for it. Neither given clears it.
  private async setAvatar(uid: string, name: string, rawPng: unknown, fromGithub: boolean) {
    this.touch(uid, name)
    if (!this.avatarsBy.hit(uid, AVATARS_PER_HOUR, Date.now())) {
      return json({ error: 'too many pictures, try again later' }, 429)
    }
    const person = this.people.get(uid)
    if (person === undefined) return json({ error: 'not here' }, 400)

    let picture = ''
    if (fromGithub) {
      if (person.github === '') return json({ error: 'set a GitHub username first' }, 400)
      try {
        const got = await fetch(`https://github.com/${person.github}.png?size=64`, {
          headers: { 'user-agent': 'vibechat-lobby' },
        })
        const kind = (got.headers.get('content-type') ?? '').split(';')[0] ?? ''
        const bytes = new Uint8Array(await got.arrayBuffer())
        if (!got.ok || !/^image\/(png|jpeg|gif|webp)$/.test(kind) || bytes.length === 0 || bytes.length > MAX_AVATAR) {
          return json({ error: 'no usable picture on that GitHub account' }, 404)
        }
        let text = ''
        for (const byte of bytes) text += String.fromCharCode(byte)
        picture = `data:${kind};base64,${btoa(text)}`
      } catch {
        return json({ error: 'GitHub could not be reached' }, 502)
      }
    } else if (typeof rawPng === 'string' && rawPng !== '') {
      // Only a real PNG or JPEG of a sane size is kept: it is shown to others.
      if (!/^[A-Za-z0-9+/]+=*$/.test(rawPng) || rawPng.length > (MAX_AVATAR * 4) / 3 + 4) {
        return json({ error: 'not a picture, or too large' }, 400)
      }
      let head: string
      try {
        head = atob(rawPng.slice(0, 16))
      } catch {
        return json({ error: 'not a picture' }, 400)
      }
      const isPng = head.startsWith('\x89PNG')
      const isJpeg = head.startsWith('\xff\xd8\xff')
      if (!isPng && !isJpeg) return json({ error: 'only PNG and JPEG pictures' }, 400)
      picture = `data:image/${isPng ? 'png' : 'jpeg'};base64,${rawPng}`
    }

    const version = picture === '' ? 0 : Date.now()
    this.ctx.storage.sql.exec(
      'UPDATE members SET avatar = ?, avatar_v = ? WHERE pid = ?',
      picture === '' ? null : picture,
      version,
      pidOf(uid),
    )
    person.av = version
    this.wake()

    return json({ ok: true, av: version })
  }

  // The pictures of the people asked for, by public id; those with none are
  // left out.
  private avatars(uid: string, name: string, rawIds: unknown) {
    this.touch(uid, name)
    const ids = Array.isArray(rawIds)
      ? rawIds.filter((one): one is string => typeof one === 'string' && /^[0-9a-f]{16}$/.test(one)).slice(0, 40)
      : []
    const found: Record<string, { v: number; data: string }> = {}
    for (const id of ids) {
      const row = this.ctx.storage.sql
        .exec<{ avatar: string | null; avatar_v: number | null }>(
          'SELECT avatar, avatar_v FROM members WHERE pid = ?',
          id,
        )
        .toArray()[0]
      if (row?.avatar) found[id] = { v: row.avatar_v ?? 0, data: row.avatar }
    }

    return json({ avatars: found })
  }

  // What a person shares about themselves: a GitHub name, a website, a line
  // about what they do. Only a real GitHub name and a real web address are
  // kept, since the others are shown them as links.
  private profile(
    uid: string,
    name: string,
    rawGithub: unknown,
    rawSite: unknown,
    rawBio: unknown,
    rawTz: unknown,
  ) {
    this.touch(uid, name)
    const person = this.people.get(uid)
    if (person === undefined) return json({ error: 'not here' }, 400)

    const handle = clean(rawGithub, 80)
      .replace(/^https?:\/\/(www\.)?github\.com\//i, '')
      .replace(/^@/, '')
      .replace(/\/.*$/, '')
    const github = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/.test(handle) ? handle : ''

    let site = clean(rawSite, 200)
    if (site !== '' && !/^https?:\/\//i.test(site)) site = `https://${site}`
    try {
      const parsed = new URL(site)
      site = /^https?:$/.test(parsed.protocol) && parsed.hostname.includes('.') ? parsed.href : ''
    } catch {
      site = ''
    }

    const bio = clean(rawBio, 80)
    // Minutes ahead of UTC, so the others can see what time it is for them.
    const offset = Number(rawTz)
    const tz = rawTz !== undefined && Number.isInteger(offset) && Math.abs(offset) <= 14 * 60 ? offset : person.tz
    this.ctx.storage.sql.exec(
      'UPDATE members SET github = ?, site = ?, bio = ?, tz = ? WHERE pid = ?',
      github,
      site,
      bio,
      tz,
      pidOf(uid),
    )
    person.github = github
    person.site = site
    person.bio = bio
    person.tz = tz
    this.wake()

    return json({ ok: true, profile: { github, site, bio } })
  }

  private leave(uid: string) {
    if (this.people.delete(uid)) {
      this.sends.delete(uid)
      this.typing.delete(uid)
      this.nets.delete(uid)
      this.wake()
    }

    return json({ ok: true })
  }

  // How the person says they are: free to chat, heads down, or away.
  private mood(uid: string, name: string, raw: unknown) {
    this.touch(uid, name)
    const person = this.people.get(uid)
    const mood = MOODS.find(one => one === raw) ?? ''
    if (person !== undefined && person.mood !== mood) {
      person.mood = mood
      this.wake()
    }

    return json({ ok: true })
  }

  // The person is writing: said for a few seconds, then it lapses by itself.
  private types(uid: string, name: string, to: unknown, room: unknown) {
    this.touch(uid, name)
    const code = asCode(room)
    const isInRoom = code !== '' && this.isMember(code, uid)
    this.typing.set(uid, {
      until: Date.now() + TYPING_MS,
      toUid: isInRoom ? null : (this.memberOf(to)?.uid ?? null),
      room: isInRoom ? code : null,
    })
    this.wake()
    setTimeout(() => {
      const held = this.typing.get(uid)
      if (held !== undefined && held.until <= Date.now()) {
        this.typing.delete(uid)
        this.wake()
      }
    }, TYPING_MS + 100)

    return json({ ok: true })
  }

  // A private room: whoever has its code can join and read it.
  private createRoom(uid: string, name: string, raw: unknown, net: string) {
    this.touch(uid, name)
    const title = clean(raw, MAX_TITLE)
    if (title === '') return json({ error: 'a room needs a name' }, 400)
    if (this.roomsOf(uid).length >= MAX_ROOMS) return json({ error: 'too many rooms' }, 429)
    if (!this.isStaff(uid)) {
      const all = this.ctx.storage.sql.exec<{ n: number }>('SELECT COUNT(*) AS n FROM rooms').one().n
      if (all >= MAX_ROOMS_ALL || !this.roomsBy.hit(net, ROOMS_PER_NET, Date.now())) {
        return json({ error: 'too many rooms made lately, try again later' }, 429)
      }
    }

    const sql = this.ctx.storage.sql
    let code = newCode()
    while (sql.exec('SELECT 1 FROM rooms WHERE code = ?', code).toArray().length > 0) code = newCode()
    sql.exec(
      'INSERT INTO rooms (code, title, owner_uid, created_at) VALUES (?, ?, ?, ?)',
      code,
      title,
      uid,
      Date.now(),
    )
    sql.exec('INSERT INTO room_members (code, uid) VALUES (?, ?)', code, uid)
    this.add(uid, name, `opened the room "${title}"`, 'join', null, null, code)

    return json({ room: this.roomsOf(uid).find(one => one.code === code), messages: [] })
  }

  private joinRoom(uid: string, name: string, raw: unknown) {
    this.touch(uid, name)
    // Guessing codes is slow on purpose.
    const now = Date.now()
    const recent = (this.tries.get(uid) ?? []).filter(at => now - at < 60_000)
    if (recent.length >= TRIES) return json({ error: 'slow down' }, 429)
    this.tries.set(uid, [...recent, now])

    const code = asCode(raw)
    const sql = this.ctx.storage.sql
    if (code === '' || sql.exec('SELECT 1 FROM rooms WHERE code = ?', code).toArray().length === 0) {
      return json({ error: 'no room has that code' }, 404)
    }
    if (!this.isMember(code, uid)) {
      if (this.roomsOf(uid).length >= MAX_ROOMS) return json({ error: 'too many rooms' }, 429)
      sql.exec('INSERT INTO room_members (code, uid) VALUES (?, ?)', code, uid)
      this.add(uid, name, 'joined the room', 'join', null, null, code)
    }
    // What was said before they came: the poll only sends what is new.
    const rows = sql
      .exec<Row>('SELECT * FROM messages WHERE room = ? ORDER BY id DESC LIMIT ?', code, ROOM_BACKLOG)
      .toArray()
      .reverse()

    return json({
      room: this.roomsOf(uid).find(one => one.code === code),
      messages: rows.map(row => this.shape(row, uid)),
    })
  }

  private leaveRoom(uid: string, name: string, raw: unknown) {
    this.touch(uid, name)
    const code = asCode(raw)
    if (this.isMember(code, uid)) {
      this.add(uid, name, 'left the room', 'leave', null, null, code)
      this.ctx.storage.sql.exec('DELETE FROM room_members WHERE code = ? AND uid = ?', code, uid)
      this.wake()
    }

    return json({ ok: true })
  }

  private isMember(code: string, uid: string) {
    return (
      this.ctx.storage.sql
        .exec('SELECT 1 FROM room_members WHERE code = ? AND uid = ?', code, uid)
        .toArray().length > 0
    )
  }

  // The rooms a person is in: how many belong, and how many are here now.
  private roomsOf(uid: string) {
    const sql = this.ctx.storage.sql

    return sql
      .exec<{ code: string; title: string; topic: string | null; pin: number | null; keep: number | null }>(
        'SELECT r.code, r.title, r.topic, r.pin, r.keep FROM rooms r JOIN room_members m ON m.code = r.code WHERE m.uid = ? ORDER BY r.created_at',
        uid,
      )
      .toArray()
      .map(room => {
        const members = sql
          .exec<{ uid: string; name: string | null }>(
            'SELECT rm.uid, m.name FROM room_members rm LEFT JOIN members m ON m.uid = rm.uid WHERE rm.code = ?',
            room.code,
          )
          .toArray()
        const pinned =
          room.pin === null
            ? undefined
            : sql
                .exec<{ id: number; name: string; text: string }>(
                  "SELECT id, name, text FROM messages WHERE id = ? AND room = ? AND kind = 'say'",
                  room.pin,
                  room.code,
                )
                .toArray()[0]

        return {
          code: room.code,
          title: room.title,
          members: members.length,
          here: members.filter(member => this.people.has(member.uid)).length,
          keep: room.keep ?? KEEP_DAYS,
          ...(room.topic === null || room.topic === '' ? {} : { topic: room.topic }),
          ...(pinned === undefined ? {} : { pin: pinned }),
          people: members
            .map(member => ({
              id: pidOf(member.uid),
              name: this.people.get(member.uid)?.name ?? member.name ?? 'someone',
              isHere: this.people.has(member.uid),
            }))
            .sort((a, b) => a.name.localeCompare(b.name)),
        }
      })
  }

  // What a room is about, set by anyone in it and shown at its top.
  private setTopic(uid: string, name: string, rawCode: unknown, raw: unknown) {
    this.touch(uid, name)
    const code = asCode(rawCode)
    if (!this.isMember(code, uid)) return json({ error: 'not in that room' }, 403)
    const topic = clean(raw, MAX_TOPIC)
    this.ctx.storage.sql.exec('UPDATE rooms SET topic = ? WHERE code = ?', topic, code)
    this.add(uid, name, topic === '' ? 'cleared the topic' : `set the topic: ${topic}`, 'note', null, null, code)

    return json({ ok: true })
  }

  // Turns this person's private messages on or off. Off, nobody can message
  // them privately and they cannot message anyone; everyone's panel is told,
  // so it stops offering to.
  private setDms(uid: string, name: string, isOn: boolean) {
    this.touch(uid, name)
    this.ctx.storage.sql.exec('UPDATE members SET no_dm = ? WHERE pid = ?', isOn ? 0 : 1, pidOf(uid))
    const person = this.people.get(uid)
    if (person !== undefined) person.noDm = !isOn
    this.wake()

    return json({ ok: true })
  }

  // How long a room keeps its messages, set by anyone in it: a day, a week,
  // a month, or the 90 days everything is kept at most.
  private setKeep(uid: string, name: string, rawCode: unknown, rawDays: unknown) {
    this.touch(uid, name)
    const code = asCode(rawCode)
    if (!this.isMember(code, uid)) return json({ error: 'not in that room' }, 403)
    const days = Number(rawDays)
    if (!KEEP_CHOICES.includes(days)) return json({ error: 'choose 1, 7, 30 or 90 days' }, 400)
    this.ctx.storage.sql.exec('UPDATE rooms SET keep = ? WHERE code = ?', days, code)
    this.prune(Date.now())
    this.add(
      uid,
      name,
      `set messages here to disappear after ${days === 1 ? 'a day' : `${days} days`}`,
      'note',
      null,
      null,
      code,
    )

    return json({ ok: true })
  }

  // Deletes what is past its time: anything after 90 days, and a room's
  // messages after the shorter time it chose.
  private prune(now: number) {
    const sql = this.ctx.storage.sql
    sql.exec('DELETE FROM messages WHERE ts < ?', now - KEEP_DAYS * DAY_MS)
    sql.exec(
      'DELETE FROM messages WHERE room IS NOT NULL AND ts < ? - COALESCE((SELECT keep FROM rooms WHERE rooms.code = messages.room), ?) * ?',
      now,
      KEEP_DAYS,
      DAY_MS,
    )
  }

  // One message of a room kept at its top; 0 takes it down again.
  private setPin(uid: string, name: string, rawCode: unknown, rawId: unknown) {
    this.touch(uid, name)
    const code = asCode(rawCode)
    if (!this.isMember(code, uid)) return json({ error: 'not in that room' }, 403)
    const id = Number(rawId)
    const sql = this.ctx.storage.sql
    const isThere =
      Number.isInteger(id) &&
      id > 0 &&
      sql.exec("SELECT 1 FROM messages WHERE id = ? AND room = ? AND kind = 'say'", id, code).toArray().length > 0
    if (id !== 0 && !isThere) return json({ error: 'no such message in that room' }, 404)
    sql.exec('UPDATE rooms SET pin = ? WHERE code = ?', isThere ? id : null, code)
    this.add(uid, name, isThere ? 'pinned a message' : 'unpinned the message', 'note', null, null, code)

    return json({ ok: true })
  }

  // Messages older than what a person has, for one conversation: the lobby,
  // a room of theirs, or their private chat with one person.
  private history(uid: string, name: string, rawBefore: unknown, to: unknown, room: unknown) {
    this.touch(uid, name)
    const before = Number(rawBefore)
    if (!Number.isInteger(before) || before <= 0) return json({ error: 'before is required' }, 400)
    const sql = this.ctx.storage.sql
    const code = asCode(room)
    let rows: Row[]
    if (code !== '') {
      if (!this.isMember(code, uid)) return json({ error: 'not in that room' }, 403)
      rows = sql
        .exec<Row>('SELECT * FROM messages WHERE id < ? AND room = ? ORDER BY id DESC LIMIT ?', before, code, PAGE)
        .toArray()
    } else if (typeof to === 'string' && to !== '') {
      const other = this.memberOf(to)
      if (other === undefined) return json({ error: 'nobody by that id' }, 404)
      rows = sql
        .exec<Row>(
          'SELECT * FROM messages WHERE id < ? AND room IS NULL AND ((uid = ? AND to_uid = ?) OR (uid = ? AND to_uid = ?)) ORDER BY id DESC LIMIT ?',
          before,
          uid,
          other.uid,
          other.uid,
          uid,
          PAGE,
        )
        .toArray()
    } else {
      rows = sql
        .exec<Row>(
          'SELECT * FROM messages WHERE id < ? AND room IS NULL AND to_uid IS NULL ORDER BY id DESC LIMIT ?',
          before,
          PAGE,
        )
        .toArray()
    }

    return json({ messages: rows.reverse().map(row => this.shape(row, uid)), more: rows.length === PAGE })
  }

  // A voice room's introductions. The audio itself goes straight between the
  // people in it; this only tells each who else is there and passes along
  // what they need to connect.
  private voice(net: string) {
    // Only so many voice connections at once, in all and from a network.
    let fromNet = 0
    for (const one of this.sockets.values()) if (one.net === net) fromNet += 1
    if (this.sockets.size >= MAX_SOCKETS || fromNet >= MAX_SOCKETS_PER_NET) {
      return json({ error: 'voice is busy, try again in a moment' }, 503)
    }
    const pair = new WebSocketPair()
    const client = pair[0]
    const socket = pair[1]
    socket.accept()
    this.sockets.set(socket, { net, marks: [] })
    // A connection that joins no call is closed.
    setTimeout(() => {
      if (this.voices.has(socket) || !this.sockets.has(socket)) return
      try {
        socket.close(1008, 'joined nothing')
      } catch {
        // Gone already.
      }
      this.hungUp(socket)
    }, 15_000)
    socket.addEventListener('message', event => this.heard(socket, event.data))
    socket.addEventListener('close', () => this.hungUp(socket))
    socket.addEventListener('error', () => this.hungUp(socket))

    return new Response(null, { status: 101, webSocket: client })
  }

  private tell(room: string, message: unknown, but?: WebSocket) {
    const text = JSON.stringify(message)
    for (const [socket, one] of this.voices) {
      if (one.room !== room || socket === but) continue
      try {
        socket.send(text)
      } catch {
        // A socket that is going: its close takes it off the list.
      }
    }
  }

  private heard(socket: WebSocket, raw: unknown) {
    // A connection that floods is closed.
    const meter = this.sockets.get(socket)
    if (meter !== undefined) {
      const now = Date.now()
      meter.marks = meter.marks.filter(at => now - at < 10_000)
      if (meter.marks.length >= VOICE_BURST) {
        try {
          socket.close(1008, 'too fast')
        } catch {
          // Gone already.
        }
        this.hungUp(socket)

        return
      }
      meter.marks.push(now)
    }
    if (typeof raw !== 'string' || raw.length > 20_000) return
    let data: {
      type?: unknown
      room?: unknown
      name?: unknown
      to?: unknown
      data?: unknown
      muted?: unknown
      ticket?: unknown
      on?: unknown
    }
    try {
      data = JSON.parse(raw)
    } catch {
      return
    }
    const me = this.voices.get(socket)
    if (data.type === 'join' && me === undefined) {
      // The lobby's voice room is open; a private room's is open to whoever
      // has its code, as the room itself is.
      const code = data.room === 'lobby' ? 'lobby' : asCode(data.room)
      const exists =
        code === 'lobby' ||
        (code !== '' && this.ctx.storage.sql.exec('SELECT 1 FROM rooms WHERE code = ?', code).toArray().length > 0)
      const there = [...this.voices.values()].filter(one => one.room === code)
      if (!exists || there.length >= MAX_VOICE) {
        socket.send(JSON.stringify({ type: 'refused', why: exists ? 'full' : 'gone' }))
        socket.close(1008, 'refused')

        return
      }
      const id = crypto.randomUUID().slice(0, 8)
      const name = clean(data.name, MAX_NAME) || 'guest'
      const ticket = typeof data.ticket === 'string' ? data.ticket.slice(0, 64) : ''
      this.voices.set(socket, { room: code, id, name, ticket, isMuted: false, isSpeaking: false })
      socket.send(JSON.stringify({ type: 'joined', id, peers: there.map(one => ({ id: one.id, name: one.name })) }))
      this.tell(code, { type: 'peer-joined', id, name }, socket)
      this.wake()

      return
    }
    if (me === undefined) return
    if (data.type === 'signal' && typeof data.to === 'string') {
      for (const [other, them] of this.voices) {
        if (them.room === me.room && them.id === data.to) {
          other.send(JSON.stringify({ type: 'signal', from: me.id, data: data.data }))
        }
      }
    } else if (data.type === 'state') {
      me.isMuted = data.muted === true
      if (me.isMuted) me.isSpeaking = false
      this.tell(me.room, { type: 'state', id: me.id, muted: me.isMuted }, socket)
      this.wake()
    } else if (data.type === 'speaking') {
      // Who is speaking changes often: the panels are told at most a few
      // times a second.
      const isOn = data.on === true && !me.isMuted
      if (me.isSpeaking !== isOn) {
        me.isSpeaking = isOn
        this.wakeSoon()
      }
    }
  }

  private hungUp(socket: WebSocket) {
    this.sockets.delete(socket)
    const me = this.voices.get(socket)
    if (me === undefined) return
    this.voices.delete(socket)
    this.tell(me.room, { type: 'peer-left', id: me.id })
    this.wake()
  }

  private wakeSoon() {
    if (this.isWaking) return
    this.isWaking = true
    setTimeout(() => {
      this.isWaking = false
      this.wake()
    }, 350)
  }

  // The call the panel that holds this ticket is in, if its voice page is
  // connected.
  private callOf(ticket: unknown) {
    if (typeof ticket !== 'string' || ticket.length < 16) return undefined
    for (const one of this.voices.values()) {
      if (one.ticket === ticket) return { room: one.room, isMuted: one.isMuted }
    }

    return undefined
  }

  // The panel's buttons: mute, unmute or leave the call its voice page is in.
  private control(uid: string, name: string, ticket: unknown, action: unknown) {
    this.touch(uid, name)
    if (typeof ticket !== 'string' || ticket.length < 16) return json({ error: 'no call' }, 404)
    if (action !== 'mute' && action !== 'unmute' && action !== 'leave') {
      return json({ error: 'mute, unmute or leave' }, 400)
    }
    for (const [socket, one] of this.voices) {
      if (one.ticket !== ticket) continue
      socket.send(JSON.stringify({ type: 'control', action }))

      return json({ ok: true })
    }

    return json({ error: 'no call' }, 404)
  }

  // Who is talking where, as far as this person may know: the lobby's voice
  // room and those of the rooms they are in.
  private inVoice(uid: string) {
    const rooms = new Map<string, { name: string; isMuted: boolean; isSpeaking: boolean }[]>()
    for (const one of this.voices.values()) {
      if (one.room !== 'lobby' && !this.isMember(one.room, uid)) continue
      rooms.set(one.room, [
        ...(rooms.get(one.room) ?? []),
        { name: one.name, isMuted: one.isMuted, isSpeaking: one.isSpeaking },
      ])
    }

    return [...rooms].map(([room, people]) => ({ room, names: people.map(one => one.name), people }))
  }

  private memberOf(pid: unknown) {
    return typeof pid === 'string' && pid !== ''
      ? this.ctx.storage.sql
          .exec<{ uid: string; name: string }>('SELECT uid, name FROM members WHERE pid = ?', pid)
          .toArray()[0]
      : undefined
  }

  // How lively the lobby has been over the last day.
  private stats() {
    const sql = this.ctx.storage.sql
    const since = Date.now() - DAY_MS

    return {
      today: sql
        .exec<{ n: number }>(
          "SELECT COUNT(*) AS n FROM messages WHERE room IS NULL AND to_uid IS NULL AND kind = 'say' AND ts > ?",
          since,
        )
        .one().n,
      visitors: sql
        .exec<{ n: number }>('SELECT COUNT(*) AS n FROM members WHERE last_seen > ?', since)
        .one().n,
    }
  }

  // Who this person can see writing: in the lobby, in a room of theirs, or
  // to them alone.
  private writing(uid: string) {
    const now = Date.now()

    return [...this.typing.entries()]
      .filter(([who, held]) => who !== uid && held.until > now)
      .filter(([, held]) =>
        held.room !== null
          ? this.isMember(held.room, uid)
          : held.toUid === null || held.toUid === uid,
      )
      .map(([who, held]) => ({
        id: pidOf(who),
        name: this.people.get(who)?.name ?? '',
        isPrivate: held.toUid !== null,
        ...(held.room === null ? {} : { room: held.room }),
      }))
      .filter(one => one.name !== '')
  }

  private wake() {
    for (const wake of this.waiters) wake()
    this.waiters.clear()
  }

  // Marks the person present. Coming and going wake the others, so who is
  // here stays current, and are not written into the lobby's history.
  private touch(uid: string, name: string) {
    const now = Date.now()
    const hasChanged = this.expire(now)

    const known = this.people.get(uid)
    // What a person put on their profile is kept with them, and read back
    // the first time they are seen again.
    const kept =
      known ??
      this.ctx.storage.sql
        .exec<{
          github: string | null
          site: string | null
          bio: string | null
          tz: number | null
          avatar_v?: number | null
          no_dm?: number | null
        }>('SELECT github, site, bio, tz, avatar_v, no_dm FROM members WHERE pid = ?',
          pidOf(uid),
        )
        .toArray()[0]
    this.people.set(uid, {
      name,
      seenAt: now,
      mood: known?.mood ?? '',
      github: kept?.github ?? '',
      site: kept?.site ?? '',
      bio: kept?.bio ?? '',
      tz: kept?.tz ?? null,
      av: known?.av ?? (kept && 'avatar_v' in kept ? (kept.avatar_v ?? 0) : 0),
      noDm: known?.noDm ?? (kept !== undefined && 'no_dm' in kept && kept.no_dm === 1),
    })
    if (known?.name !== name) {
      this.ctx.storage.sql.exec(
        'INSERT INTO members (pid, uid, name, last_seen) VALUES (?, ?, ?, ?) ON CONFLICT (pid) DO UPDATE SET name = excluded.name, last_seen = excluded.last_seen',
        pidOf(uid),
        uid,
        name,
        now,
      )
    }
    if (known !== undefined && known.name !== name) {
      this.add(uid, name, `${known.name} is now ${name}`, 'rename')
    } else if (known === undefined || hasChanged) {
      this.wake()
    }
  }

  private add(
    uid: string,
    name: string,
    text: string,
    kind: string,
    toUid: string | null = null,
    toName: string | null = null,
    room: string | null = null,
    ref: number | null = null,
  ) {
    const sql = this.ctx.storage.sql
    sql.exec(
      'INSERT INTO messages (ts, uid, name, text, kind, to_uid, to_name, room, ref) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      Date.now(),
      uid,
      name,
      text,
      kind,
      toUid,
      toName,
      room,
      ref,
    )
    sql.exec('DELETE FROM messages WHERE id <= (SELECT MAX(id) FROM messages) - ?', KEPT)
    this.wake()
  }

  // A cursor ahead of the room (the room was reset) starts over.
  private clamp(since: number) {
    const top = this.ctx.storage.sql
      .exec<{ top: number | null }>('SELECT MAX(id) AS top FROM messages')
      .one().top

    return since > (top ?? 0) ? 0 : since
  }

  private after(since: number, uid: string): Row[] {
    const sql = this.ctx.storage.sql
    const from = this.clamp(since)
    if (from > 0) {
      return sql
        .exec<Row>(
          `SELECT * FROM messages WHERE id > ? AND ${VISIBLE} ORDER BY id LIMIT 200`,
          from,
          uid,
          uid,
          uid,
        )
        .toArray()
    }

    return sql
      .exec<Row>(
        `SELECT * FROM messages WHERE ${VISIBLE} ORDER BY id DESC LIMIT ?`,
        uid,
        uid,
        uid,
        BACKLOG,
      )
      .toArray()
      .reverse()
  }

  private present() {
    return [...this.people.entries()]
      .map(([uid, person]) => ({
        id: pidOf(uid),
        name: person.name,
        mood: person.mood,
        ...(person.github === '' ? {} : { github: person.github }),
        ...(person.site === '' ? {} : { site: person.site }),
        ...(person.bio === '' ? {} : { bio: person.bio }),
        ...(person.tz === null ? {} : { tz: person.tz }),
        ...(person.av === 0 ? {} : { av: person.av }),
        ...(person.noDm ? { noDm: true } : {}),
      }))
      .sort((a, b) => a.name.localeCompare(b.name))
  }

  private news() {
    return new Promise<void>(resolve => {
      const wake = () => {
        clearTimeout(timer)
        this.waiters.delete(wake)
        resolve()
      }
      const timer = setTimeout(wake, HOLD_MS)
      this.waiters.add(wake)
    })
  }
}

// Until when the lobby said it is resting, as this Worker last heard: until
// then requests are turned away here and never reach it.
let restUntil = 0

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const path = new URL(request.url).pathname
    // Cloudflare's own limiter first, per network: a flood from one place is
    // turned away before it costs the lobby anything.
    const net = netOf(request.headers.get('cf-connecting-ip') ?? 'local')
    if (env.BY_IP !== undefined) {
      const { success } = await env.BY_IP.limit({ key: net }).catch(() => ({ success: true }))
      if (!success) return json({ error: 'slow down' }, 429)
    }
    // Nothing here is for other websites. A page on another site that tries
    // to use its visitor's browser to reach the lobby is turned away: by its
    // origin, and (for a page that hides its origin) because only JSON is
    // taken, which a browser will not send across sites without asking first,
    // and the lobby never says yes.
    const origin = request.headers.get('origin')
    if (origin !== null && /^https?:\/\//i.test(origin) && origin !== new URL(request.url).origin) {
      return json({ error: 'not from here' }, 403)
    }
    if (request.method === 'OPTIONS') return json({ error: 'not from here' }, 403)
    if (
      request.method === 'POST' &&
      !(request.headers.get('content-type') ?? '').toLowerCase().startsWith('application/json')
    ) {
      return json({ error: 'JSON only' }, 415)
    }
    if (path === '/') return json({ service: 'vibechat', lobby: 'lobby', version: VERSION })
    if (path === '/voice') {
      return new Response(VOICE_PAGE, {
        headers: {
          'content-type': 'text/html; charset=utf-8',
          'cache-control': 'no-store',
          'referrer-policy': 'no-referrer',
          'x-content-type-options': 'nosniff',
          // The page is whole in itself: its own script and style, and a
          // socket back to this server.
          'content-security-policy':
            "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self' wss: ws:; media-src blob: mediastream:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
          'permissions-policy': 'microphone=(self)',
        },
      })
    }
    if (!PATHS.includes(path)) return json({ error: 'not found' }, 404)

    const now = Date.now()
    if (now < PAUSED_UNTIL) return json({ error: 'restarting, try again shortly' }, 503)
    if (now < restUntil) return json({ error: 'the lobby is resting until tomorrow' }, 503)
    if (Number(request.headers.get('content-length') ?? 0) > MAX_BODY) {
      return json({ error: 'too large' }, 413)
    }

    // One object for everyone: the lobby, its rooms and its private chats.
    const stamped = new Request(request)
    stamped.headers.set('x-vibechat-version', String(VERSION))
    stamped.headers.set('x-vibechat-net', net)

    const answer = await env.LOBBY.get(env.LOBBY.idFromName('lobby')).fetch(stamped)
    const rest = Number(answer.headers.get('x-vibechat-rest') ?? 0)
    if (rest > now) restUntil = rest

    return answer
  },
} satisfies ExportedHandler<Env>
