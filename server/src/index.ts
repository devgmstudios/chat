// vibechat lobby: one Durable Object holds the lobby, the private rooms and
// the private chats. Clients long-poll it (POST /poll), so a message reaches
// everyone the moment it is sent, and post with POST /send. Claude Code
// add-ons have HTTP only, no WebSocket, which is why the realtime channel is
// a held request.
import { DurableObject } from 'cloudflare:workers'

import { VOICE_PAGE } from './voice'

type Env = { LOBBY: DurableObjectNamespace<Lobby> }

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
const VERSION = 11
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
const MAX_NAME = 24
const MAX_TITLE = 32
const MAX_ROOMS = 20 // rooms one person may be in
const TYPING_MS = 5_000 // how long "is typing" stands after a keystroke
const DAY_MS = 86_400_000
const MOODS = ['', 'free', 'busy', 'away'] as const
const BURST = 5 // messages allowed per BURST_MS, per person
const BURST_MS = 5_000
const TRIES = 8 // room codes one person may try per minute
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
  '/voice/ws',
  '/voice/control',
  '/avatar',
  '/avatars',
]

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json',
      'cache-control': 'no-store',
      'access-control-allow-origin': '*',
    },
  })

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
    ]) {
      try {
        sql.exec(`ALTER TABLE ${column}`)
      } catch {
        // The column is there already.
      }
    }
  }

  async fetch(request: Request): Promise<Response> {
    if (Number(request.headers.get('x-vibechat-version')) > VERSION) {
      // Newer code is deployed: end this object so the next request gets it.
      this.ctx.abort('newer code is deployed')
    }
    if (request.headers.get('upgrade')?.toLowerCase() === 'websocket') return this.voice()
    if (request.method !== 'POST') return json({ error: 'POST only' }, 405)

    let body: Record<string, unknown>
    try {
      body = (await request.json()) as Record<string, unknown>
    } catch {
      return json({ error: 'body must be JSON' }, 400)
    }

    const uid = body.uid
    const name = clean(body.name, MAX_NAME)
    if (!isUid(uid) || name === '') {
      return json({ error: 'uid and name are required' }, 400)
    }

    const path = new URL(request.url).pathname
    if (path === '/poll') return this.poll(uid, name, Number(body.since) || 0, body.ticket)
    if (path === '/voice/control') return this.control(uid, name, body.ticket, body.action)
    if (path === '/avatar') return this.setAvatar(uid, name, body.png, body.github === true)
    if (path === '/avatars') return this.avatars(uid, name, body.ids)
    if (path === '/send') return this.send(uid, name, body.text, body.to, body.room, body.reply)
    if (path === '/leave') return this.leave(uid)
    if (path === '/mood') return this.mood(uid, name, body.mood)
    if (path === '/typing') return this.types(uid, name, body.to, body.room)
    if (path === '/room/create') return this.createRoom(uid, name, body.title)
    if (path === '/room/join') return this.joinRoom(uid, name, body.code)
    if (path === '/room/leave') return this.leaveRoom(uid, name, body.code)
    if (path === '/react') return this.react(uid, name, body.id, body.emoji, body.off)
    if (path === '/edit') return this.edit(uid, name, body.id, body.text)
    if (path === '/delete') return this.remove(uid, name, body.id)
    if (path === '/profile') return this.profile(uid, name, body.github, body.site, body.bio, body.tz)
    if (path === '/history') return this.history(uid, name, body.before, body.to, body.room)
    if (path === '/room/topic') return this.setTopic(uid, name, body.code, body.topic)
    if (path === '/room/pin') return this.setPin(uid, name, body.code, body.id)

    return json({ error: 'not found' }, 404)
  }

  private async poll(uid: string, name: string, since: number, ticket: unknown) {
    this.touch(uid, name)

    let rows = this.after(since, uid)
    if (rows.length === 0) {
      await this.news()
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
  private remove(uid: string, name: string, rawId: unknown) {
    this.touch(uid, name)
    const target = this.own(uid, rawId)
    if (target === undefined) return json({ error: 'no such message of yours' }, 404)
    this.ctx.storage.sql.exec(
      "DELETE FROM messages WHERE id = ? OR (ref = ? AND kind IN ('react', 'unreact', 'edit'))",
      target.id,
      target.id,
    )
    this.add(uid, name, '', 'delete', target.to_uid, target.to_name, target.room, target.id)

    return json({ ok: true })
  }

  // A person's picture: a small image the panel already shrank, or their
  // GitHub picture, which is fetched here once so that no panel ever calls
  // out for it. Neither given clears it.
  private async setAvatar(uid: string, name: string, rawPng: unknown, fromGithub: boolean) {
    this.touch(uid, name)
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
  private createRoom(uid: string, name: string, raw: unknown) {
    this.touch(uid, name)
    const title = clean(raw, MAX_TITLE)
    if (title === '') return json({ error: 'a room needs a name' }, 400)
    if (this.roomsOf(uid).length >= MAX_ROOMS) return json({ error: 'too many rooms' }, 429)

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
      .exec<{ code: string; title: string; topic: string | null; pin: number | null }>(
        'SELECT r.code, r.title, r.topic, r.pin FROM rooms r JOIN room_members m ON m.code = r.code WHERE m.uid = ? ORDER BY r.created_at',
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
  private voice() {
    const pair = new WebSocketPair()
    const client = pair[0]
    const socket = pair[1]
    socket.accept()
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
    let hasChanged = false
    for (const [id, person] of this.people) {
      if (now - person.seenAt > AWAY_MS) {
        this.people.delete(id)
        this.sends.delete(id)
        this.typing.delete(id)
        hasChanged = true
      }
    }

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
        }>('SELECT github, site, bio, tz, avatar_v FROM members WHERE pid = ?',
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

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const path = new URL(request.url).pathname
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

    if (Date.now() < PAUSED_UNTIL) return json({ error: 'restarting, try again shortly' }, 503)

    // One object for everyone: the lobby, its rooms and its private chats.
    const stamped = new Request(request)
    stamped.headers.set('x-vibechat-version', String(VERSION))

    return env.LOBBY.get(env.LOBBY.idFromName('lobby')).fetch(stamped)
  },
} satisfies ExportedHandler<Env>
