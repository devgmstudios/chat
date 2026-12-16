export type ChatLine = {
  id: number
  ts: number
  name: string
  text: string
  kind: 'say' | 'join' | 'leave' | 'rename' | 'react' | 'unreact' | 'edit' | 'delete' | 'note'
  isMine: boolean
  /** The sender's public id. */
  from: string
  /** Present on a private message: the public id and name of who it is for. */
  to?: string
  toName?: string
  /** Present on a message in a private room: the room's code. */
  room?: string
  /** On a reaction, an edit or a delete: the id of the message it is about. On a reply: the message it answers. */
  ref?: number
}

export type ChatMood = '' | 'free' | 'busy' | 'away'

/** Someone in the lobby, with what they chose to share about themselves. */
export type Person = {
  id: string
  name: string
  mood?: string
  /** Their GitHub username. */
  github?: string
  /** Their website, a full http(s) address. */
  site?: string
  /** A line about them. */
  bio?: string
  /** How many minutes their clock is ahead of UTC. */
  tz?: number
  /** Which picture they have: when it was set; absent for none. */
  av?: number
  /** True when they turned private messages off. */
  noDm?: boolean
}

export type Typist = { id: string; name: string; isPrivate: boolean; room?: string }

/** A private room this person is in: how many belong, and how many are here. */
export type RoomInfo = {
  code: string
  title: string
  members: number
  here: number
  /** How many days the room keeps its messages. */
  keep?: number
  /** What the room is about. */
  topic?: string
  /** The message pinned to its top. */
  pin?: { id: number; name: string; text: string }
  /** Who belongs to it. */
  people?: { id: string; name: string; isHere: boolean }[]
}

/** Who is in a voice room: the lobby's ("lobby") or a private room's (its code). */
export type VoiceRoom = {
  room: string
  names: string[]
  /** Each person in it: whether they are muted, and whether they are speaking now. */
  people?: { name: string; isMuted: boolean; isSpeaking: boolean }[]
}

/** Who runs the lobby (`owner`) and who moderates it (`mods`), by public id. */
export type Staff = { owner: string; mods: string[] }

/** How lively the lobby has been over the last day. */
export type LobbyStats = { today: number; visitors: number }

export type ChatStatus = 'connecting' | 'online' | 'offline'

export type ChatAlerts = 'all' | 'mentions' | 'off'

/** What a person switched on or off: a sound with an alert, bad words hidden, alerts held while Claude works, links shown, private messages taken. */
export type ChatPrefs = { sound: boolean; filter: boolean; quiet: boolean; links: boolean; dms: boolean }

declare module 'claude-code' {
  interface PluginState {
    chat: {
      lines: Shaped<ChatLine[]>
      people: Shaped<Person[]>
      room: Shaped<string>
      unread: Shaped<Record<string, number>>
      mood: Shaped<ChatMood>
      typing: Shaped<Typist[]>
      closed: Shaped<string[]>
      back: Shaped<number>
      mark: Shaped<number>
      picking: Shaped<boolean>
      cleared: Shaped<Record<string, number>>
      rooms: Shaped<RoomInfo[]>
      stats: Shaped<LobbyStats>
      hiddenDay: Shaped<number>
      draft: Shaped<string>
      picked: Shaped<number>
      editing: Shaped<number>
      prefs: Shaped<ChatPrefs>
      faces: Shaped<number>
      gifs: Shaped<number>
      gifing: Shaped<boolean>
      staff: Shaped<Staff>
      banned: Shaped<{ id: string; name: string }[]>
      banAsk: Shaped<string>
      latest: Shaped<string>
      updateSkip: Shaped<string>
      updateHelp: Shaped<boolean>
      updating: Shaped<boolean>
      voices: Shaped<VoiceRoom[]>
      call: Shaped<{ room: string; isMuted: boolean }>
      calling: Shaped<string>
      voiceAsk: Shaped<string>
      muted: Shaped<string[]>
      query: Shaped<string>
      replying: Shaped<number>
      tipsSeen: Shaped<boolean>
      showMembers: Shaped<boolean>
      exhausted: Shaped<string[]>
      shade: Shaped<'auto' | 'light' | 'dark'>
      status: Shaped<ChatStatus>
      me: Shaped<string>
      sent: Shaped<number>
      alerts: Shaped<ChatAlerts>
    }
  }
}
