export type ChatLine = {
  id: number
  ts: number
  name: string
  text: string
  kind: 'say' | 'join' | 'leave' | 'rename'
  isMine: boolean
  /** The sender's public id. */
  from: string
  /** Present on a private message: the public id and name of who it is for. */
  to?: string
  toName?: string
}

export type ChatMood = '' | 'free' | 'busy' | 'away'

export type Person = { id: string; name: string; mood?: string }

export type Typist = { id: string; name: string; isPrivate: boolean }

export type ChatStatus = 'connecting' | 'online' | 'offline'

export type ChatAlerts = 'all' | 'mentions' | 'off'

declare module 'claude-code' {
  interface PluginState {
    vibechat: {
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
      status: Shaped<ChatStatus>
      me: Shaped<string>
      sent: Shaped<number>
      naming: Shaped<boolean>
      alerts: Shaped<ChatAlerts>
    }
  }
}
