// vibechat lobby: one Durable Object holds the room. Clients long-poll it
// (POST /poll), so a message reaches everyone the moment it is sent, and
// post with POST /send. Claude Code add-ons have HTTP only, no WebSocket,
// which is why the realtime channel is a held request.
import { DurableObject } from 'cloudflare:workers'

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
}

const HOLD_MS = 25_000 // how long a poll waits for news
const AWAY_MS = 45_000 // no poll for this long: the person has left
const BACKLOG = 50 // messages a newcomer is shown
const KEPT = 500 // messages the room keeps
const MAX_TEXT = 1000
const MAX_NAME = 24
const TYPING_MS = 5_000 // how long "is typing" stands after a keystroke
const MOODS = ['', 'free', 'busy', 'away'] as const
const BURST = 5// messages allowed per BURST_MS, per person
const BURST_MS = 5_000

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

export class Lobby extends DurableObject<Env> {
  private waiters = new Set<() => void>()
  private people = new Map<string, { name: string; seenAt: number; mood: string }>()
  // Who is writing now, and to whom: null for the room, else one person.
  private typing = new Map<string, { until: number; toUid: string | null }>()
  private sends = new Map<string, number[]>()

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env)
    ctx.storage.sql.exec(
      `CREATE TABLE IF NOT EXISTS messages (
         id INTEGER PRIMARY KEY AUTOINCREMENT,
         ts INTEGER NOT NULL,
         uid TEXT NOT NULL,
         name TEXT NOT NULL,
         text TEXT NOT NULL,
         kind TEXT NOT NULL
       )`,
    )
    // Direct messages: who a message is for, when it is for one person.
    for (const column of ['to_uid', 'to_name']) {
      try {
        ctx.storage.sql.exec(`ALTER TABLE messages ADD COLUMN ${column} TEXT`)
      } catch {
        // The column is there already.
      }
    }
    // Everyone who has been here, so a direct message finds them later too.
    ctx.storage.sql.exec(
      `CREATE TABLE IF NOT EXISTS members (
         pid TEXT PRIMARY KEY,
         uid TEXT NOT NULL,
         name TEXT NOT NULL
       )`,
    )
  }

  async fetch(request: Request): Promise<Response> {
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
    if (path === '/poll') return this.poll(uid, name, Number(body.since) || 0)
    if (path === '/send') return this.send(uid, name, body.text, body.to)
    if (path === '/leave') return this.leave(uid)
    if (path === '/mood') return this.mood(uid, name, body.mood)
    if (path === '/typing') return this.types(uid, name, body.to)

    return json({ error: 'not found' }, 404)
  }

  private async poll(uid: string, name: string, since: number) {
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
      messages: rows.map(row => ({
        id: row.id,
        ts: row.ts,
        name: row.name,
        text: row.text,
        kind: row.kind,
        isMine: row.uid === uid,
        from: pidOf(row.uid),
        ...(row.to_uid === null
          ? {}
          : { to: pidOf(row.to_uid), toName: row.to_name ?? '' }),
      })),
      you: { id: pidOf(uid), name },
      people: this.present(),
      typing: this.writing(uid),
    })
  }

  private send(uid: string, name: string, raw: unknown, to: unknown) {
    const text = clean(raw, MAX_TEXT, true)
    if (text === '') return json({ error: 'text is required' }, 400)

    const now = Date.now()
    const recent = (this.sends.get(uid) ?? []).filter(at => now - at < BURST_MS)
    if (recent.length >= BURST) return json({ error: 'slow down' }, 429)
    this.sends.set(uid, [...recent, now])

    this.touch(uid, name)
    this.typing.delete(uid)
    if (to === undefined || to === null || to === '') {
      this.add(uid, name, text, 'say')

      return json({ ok: true })
    }

    // For one person: only the two of them are ever sent it.
    const member =
      typeof to === 'string'
        ? this.ctx.storage.sql
            .exec<{ uid: string; name: string }>(
              'SELECT uid, name FROM members WHERE pid = ?',
              to,
            )
            .toArray()[0]
        : undefined
    if (member === undefined) return json({ error: 'nobody by that id' }, 404)
    this.add(uid, name, text, 'say', member.uid, member.name)

    return json({ ok: true })
  }

  private leave(uid: string) {
    const person = this.people.get(uid)
    if (person !== undefined) {
      this.people.delete(uid)
      this.sends.delete(uid)
      this.typing.delete(uid)
      this.add(uid, person.name, 'left', 'leave')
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
  private types(uid: string, name: string, to: unknown) {
    this.touch(uid, name)
    const member =
      typeof to === 'string' && to !== ''
        ? this.ctx.storage.sql
            .exec<{ uid: string }>('SELECT uid FROM members WHERE pid = ?', to)
            .toArray()[0]
        : undefined
    this.typing.set(uid, { until: Date.now() + TYPING_MS, toUid: member?.uid ?? null })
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

  // Who this person can see writing: in the room, or to them alone.
  private writing(uid: string) {
    const now = Date.now()

    return [...this.typing.entries()]
      .filter(([who, held]) => who !== uid && held.until > now)
      .filter(([, held]) => held.toUid === null || held.toUid === uid)
      .map(([who, held]) => ({
        id: pidOf(who),
        name: this.people.get(who)?.name ?? '',
        isPrivate: held.toUid !== null,
      }))
      .filter(one => one.name !== '')
  }

  private wake() {
    for (const wake of this.waiters) wake()
    this.waiters.clear()
  }

  // Marks the person present; a first sighting, or a new name, is announced.
  private touch(uid: string, name: string) {
    const now = Date.now()
    for (const [id, person] of this.people) {
      if (now - person.seenAt > AWAY_MS) {
        this.people.delete(id)
        this.sends.delete(id)
        this.add(id, person.name, 'left', 'leave')
      }
    }

    const known = this.people.get(uid)
    this.people.set(uid, { name, seenAt: now, mood: known?.mood ?? '' })
    if (known?.name !== name) {
      this.ctx.storage.sql.exec(
        'INSERT INTO members (pid, uid, name) VALUES (?, ?, ?) ON CONFLICT (pid) DO UPDATE SET name = excluded.name',
        pidOf(uid),
        uid,
        name,
      )
    }
    if (known === undefined) this.add(uid, name, 'joined', 'join')
    else if (known.name !== name) {
      this.add(uid, name, `${known.name} is now ${name}`, 'rename')
    }
  }

  private add(
    uid: string,
    name: string,
    text: string,
    kind: string,
    toUid: string | null = null,
    toName: string | null = null,
  ) {
    const sql = this.ctx.storage.sql
    sql.exec(
      'INSERT INTO messages (ts, uid, name, text, kind, to_uid, to_name) VALUES (?, ?, ?, ?, ?, ?, ?)',
      Date.now(),
      uid,
      name,
      text,
      kind,
      toUid,
      toName,
    )
    sql.exec(
      'DELETE FROM messages WHERE id <= (SELECT MAX(id) FROM messages) - ?',
      KEPT,
    )
    this.wake()
  }

  // A cursor ahead of the room (the room was reset) starts over.
  private clamp(since: number) {
    const top = this.ctx.storage.sql
      .exec<{ top: number | null }>('SELECT MAX(id) AS top FROM messages')
      .one().top

    return since > (top ?? 0) ? 0 : since
  }

  // What this person may read: the room's messages and their own direct ones.
  private after(since: number, uid: string): Row[] {
    const mine = '(to_uid IS NULL OR to_uid = ? OR uid = ?)'
    const sql = this.ctx.storage.sql
    const from = this.clamp(since)
    if (from > 0) {
      return sql
        .exec<Row>(
          `SELECT * FROM messages WHERE id > ? AND ${mine} ORDER BY id LIMIT 200`,
          from,
          uid,
          uid,
        )
        .toArray()
    }

    return sql
      .exec<Row>(
        `SELECT * FROM messages WHERE ${mine} ORDER BY id DESC LIMIT ?`,
        uid,
        uid,
        BACKLOG,
      )
      .toArray()
      .reverse()
  }

  private present() {
    return [...this.people.entries()]
      .map(([uid, person]) => ({ id: pidOf(uid), name: person.name, mood: person.mood }))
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
    if (path === '/') return json({ service: 'vibechat', lobby: 'lobby' })
    if (!['/poll', '/send', '/leave', '/mood', '/typing'].includes(path)) {
      return json({ error: 'not found' }, 404)
    }

    // One room for everyone: the lobby.
    return env.LOBBY.get(env.LOBBY.idFromName('lobby')).fetch(request)
  },
} satisfies ExportedHandler<Env>
