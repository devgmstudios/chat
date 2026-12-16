// The panel's look where the surface draws SVG (the desktop app, the editor,
// the phone): a banner, chat bubbles and cards, each one drawing with its
// own CSS. A terminal draws none of this and gets plain text instead.
//
// Every word from a person is escaped before it reaches markup, and text
// always sits on a shape drawn here, so it reads on a light or a dark page.

export type Drawn = { svg: string; width: number; height: number }

const FONT = "system-ui, -apple-system, 'Segoe UI', Roboto, Helvetica, Arial, 'Segoe UI Emoji', 'Apple Color Emoji', 'Noto Color Emoji', sans-serif"
const SIZE = 13
const LINE = 19
// One steady color per person; each reads on white and on near-black.
const HUES = ['#5865f2', '#3ba55d', '#faa81a', '#eb459e', '#ed4245', '#00a8fc', '#1abc9c', '#e67e22']

// Light by default; a dark page turns the cards dark. CSS outranks the
// attributes, and where a surface drops the style the light look stands.
const STYLE =
  '<style>' +
  '.card{fill:#f2f3f5}.ink{fill:#313338}.soft{fill:#6d6f78}.line{stroke:#313338}.edge{stroke:#e1e2e4}' +
  '@media (prefers-color-scheme: dark){.card{fill:#2b2d31}.ink{fill:#dbdee1}.soft{fill:#949ba4}.line{stroke:#dbdee1}.edge{stroke:#3f4147}}' +
  '</style>'

// Words made safe for markup, and the markup kept to plain ASCII: an emoji or
// an accented letter is written as a numbered reference, so no step between
// here and the screen can garble it.
export const esc = (text: string) => {
  let out = ''
  for (const letter of text) {
    const code = letter.codePointAt(0) ?? 0
    if (code < 0x20 || code === 0x7f) out += ' '
    else if (letter === '&') out += '&amp;'
    else if (letter === '<') out += '&lt;'
    else if (letter === '>') out += '&gt;'
    else if (letter === '"') out += '&quot;'
    else if (letter === "'") out += '&apos;'
    else if (code >= 0xd800 && code <= 0xdfff) out += '&#xFFFD;'
    else if (code > 0x7e) out += `&#x${code.toString(16)};`
    else out += letter
  }

  return out
}

// A name's first letter, whole even when it is an emoji.
export const initialOf = (name: string) => ([...name.trim()][0] ?? '?').toUpperCase()

export const hueOf = (name: string) => {
  let sum = 0
  for (const letter of name) sum = (sum * 31 + letter.charCodeAt(0)) % 9973

  return HUES[sum % HUES.length] ?? '#5865f2'
}

// How wide a run of text draws, near enough to wrap by: no surface here can
// measure, so each letter counts by its kind, a little on the wide side.
const widthOf = (text: string, size = SIZE) => {
  let ems = 0
  for (const letter of text) {
    const code = letter.codePointAt(0) ?? 0
    if (code > 0x2e7f) ems += 1.05
    else if (code > 0x7f) ems += 0.62
    else if (" .,;:'!|ilIjtf()[]`".includes(letter)) ems += 0.33
    else if ('MW@%mw'.includes(letter)) ems += 0.9
    else if (letter >= 'A' && letter <= 'Z') ems += 0.7
    else ems += 0.57
  }

  return ems * size
}

// The text cut into rows no wider than `max` pixels, at spaces where it can.
export const linesOf = (text: string, max: number, size = SIZE): string[] => {
  const rows: string[] = []
  for (const paragraph of text.split('\n')) {
    let row = ''
    for (const word of paragraph.split(' ')) {
      let rest = word
      // A word wider than a whole row is cut where it must be.
      while (widthOf(rest, size) > max) {
        // By whole characters, so an emoji is never cut in two.
        const letters = [...rest]
        let cut = letters.length
        while (cut > 1 && widthOf(letters.slice(0, cut).join(''), size) > max) cut -= 1
        if (row !== '') rows.push(row)
        rows.push(letters.slice(0, cut).join(''))
        row = ''
        rest = letters.slice(cut).join('')
      }
      const joined = row === '' ? rest : `${row} ${rest}`
      if (widthOf(joined, size) > max && row !== '') {
        rows.push(row)
        row = rest
      } else {
        row = joined
      }
    }
    rows.push(row)
  }

  return rows.length === 0 ? [''] : rows
}

// The dark look alone, for a person who set the panel to dark by hand.
const DARK =
  '<style>.card{fill:#2b2d31}.ink{fill:#dbdee1}.soft{fill:#949ba4}.line{stroke:#dbdee1}.edge{stroke:#3f4147}</style>'

export type Shade = 'auto' | 'light' | 'dark'

// Which look the drawings take: the page's own (auto), or one a person
// chose because the page did not say.
let shade: Shade = 'auto'

export const setShade = (next: Shade) => {
  shade = next
}

// Light is what the attributes already say, so it needs no style at all.
const style = () => (shade === 'auto' ? STYLE : shade === 'dark' ? DARK : '')

const frame = (width: number, height: number, body: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="${FONT}">${style()}${body}</svg>`

const words = (
  text: string,
  x: number,
  y: number,
  more: string,
  anchor: 'start' | 'middle' | 'end' = 'start',
) => `<text x="${x}" y="${y}" text-anchor="${anchor}" ${more}>${esc(text)}</text>`

// The strip across the top, one slim row: the name, whether the lobby is
// reachable, how lively it has been, and who is online.
export const banner = (
  width: number,
  state: 'online' | 'offline' | 'connecting',
  standing: string,
  detail: string,
): Drawn => {
  const height = 36
  const dot = state === 'online' ? '#23a55a' : state === 'offline' ? '#f23f43' : '#f0b232'
  // The detail is shown where there is room for it between the two ends.
  const room = width - 108 - widthOf(standing, 12.5) - 28
  const middle = widthOf(detail, 11.5) < room ? detail : ''

  return {
    width,
    height,
    svg: frame(
      width,
      height,
      `<rect width="${width}" height="${height}" rx="10" fill="#5865f2"/>` +
        `<circle cx="${width - 26}" cy="-10" r="34" fill="#fff" opacity="0.08"/>` +
        `<circle cx="18" cy="18" r="4.5" fill="${dot}" stroke="#fff" stroke-opacity="0.55" stroke-width="2"/>` +
        words('vibechat', 30, 23, 'font-size="14.5" font-weight="800" fill="#fff"') +
        (middle === '' ? '' : words(middle, 104, 22.5, 'font-size="11.5" fill="#fff" fill-opacity="0.82"')) +
        words(standing, width - 14, 22.5, 'font-size="12.5" font-weight="600" fill="#fff"', 'end'),
    ),
  }
}

// A card with a colored edge, a small heading and wrapped words under it.
// `hasHeart` ends the words with a small red heart, drawn (not typed), so
// it shows wherever the card does.
export const card = (
  width: number,
  heading: string,
  text: string,
  accent = '#5865f2',
  hasHeart = false,
): Drawn => {
  const rows = linesOf(text, width - 40, 13.5)
  const height = 34 + rows.length * LINE + 8

  return {
    width,
    height,
    svg: frame(
      width,
      height,
      `<rect class="card" fill="#f2f3f5" width="${width}" height="${height}" rx="12"/>` +
        `<rect x="0" y="10" width="4" height="${height - 20}" rx="2" fill="${accent}"/>` +
        words(heading.toUpperCase(), 18, 22, `font-size="10" font-weight="800" letter-spacing="1.2" fill="${accent}"`) +
        rows
          .map((row, i) =>
            // The heart is set in the line itself, so it follows the words
            // whatever their width in this person's font.
            hasHeart && i === rows.length - 1
              ? `<text x="18" y="${42 + i * LINE}" xml:space="preserve" class="ink" fill="#313338" font-size="13.5" font-weight="600">${esc(row)} <tspan style="fill:#f23f43" font-size="15">&#x2665;&#xfe0e;</tspan></text>`
              : words(row, 18, 42 + i * LINE, 'class="ink" fill="#313338" font-size="13.5" font-weight="600"'),
          )
          .join(''),
    ),
  }
}

// One person's run of messages: their badge and name, then a bubble for
// each message. This person's own sit on the accent color with no badge.
export const bubbles = (
  width: number,
  name: string,
  time: string,
  texts: readonly string[],
  isMine: boolean,
  isCall: boolean,
): Drawn => {
  const inset = isMine ? 0 : 40
  const most = Math.max(120, Math.min(width, 470) - inset)
  const wrapped = texts.map(text => linesOf(text, most - 28))
  const top = isMine ? 16 : 22
  const hue = hueOf(name)

  let y = top
  let widest = 0
  let body = ''
  for (const rows of wrapped) {
    const wide = Math.min(most, Math.max(44, Math.ceil(Math.max(...rows.map(row => widthOf(row))) + 28)))
    const tall = rows.length * LINE + 14
    widest = Math.max(widest, wide)
    body +=
      (isMine
        ? `<rect x="0" y="${y}" width="${wide}" height="${tall}" rx="14" fill="url(#m)"/>`
        : `<rect class="card" fill="#f2f3f5" x="${inset}" y="${y}" width="${wide}" height="${tall}" rx="14"${isCall ? ' stroke="#f0b232" stroke-width="2"' : ''}/>`) +
      rows
        .map((row, i) =>
          words(
            row,
            inset + 14,
            y + 20 + i * LINE,
            isMine ? `font-size="${SIZE}" fill="#fff"` : `class="ink" fill="#313338" font-size="${SIZE}"`,
          ),
        )
        .join('')
    y += tall + 4
  }

  const heading = isMine
    ? words(time, 2, 11, 'class="soft" fill="#6d6f78" font-size="10.5"')
    : `<circle cx="15" cy="${top + 15}" r="15" fill="${hue}"/>` +
      words(initialOf(name), 15, top + 20, 'font-size="14" font-weight="800" fill="#fff"', 'middle') +
      words(name, inset + 2, 14, `font-size="12.5" font-weight="700" fill="${hue}"`) +
      words(time, inset + 10 + widthOf(name, 12.5) * 1.08, 14, 'class="soft" fill="#6d6f78" font-size="10.5"')
  // A mention's outline is drawn half outside its bubble: leave it room.
  const total = Math.ceil(
    (isCall ? 2 : 0) +
    Math.max(inset + widest, isMine ? 60 : inset + 10 + widthOf(name, 12.5) * 1.08 + 44),
  )
  const height = y

  return {
    width: total,
    height,
    svg: frame(
      total,
      height,
      '<defs><linearGradient id="m" x1="0" y1="0" x2="1" y2="1">' +
        '<stop offset="0" stop-color="#5865f2"/><stop offset="1" stop-color="#5865f2"/>' +
        '</linearGradient></defs>' +
        heading +
        body,
    ),
  }
}

// A quiet line between messages: a day, "new", someone joining a room.
export const divider = (width: number, text: string, accent?: string): Drawn => {
  const height = 20
  const wide = Math.ceil(widthOf(text, 10.5) + 22)
  const left = Math.max(0, Math.floor((width - wide) / 2))

  return {
    width,
    height,
    svg: frame(
      width,
      height,
      `<rect class="card" fill="#f2f3f5" x="${left}" y="1" width="${wide}" height="18" rx="9"${accent === undefined ? '' : ` stroke="${accent}" stroke-width="1.5"`}/>` +
        words(
          text,
          left + wide / 2,
          13.5,
          accent === undefined
            ? 'class="soft" fill="#6d6f78" font-size="10.5" font-weight="600"'
            : `fill="${accent}" font-size="10.5" font-weight="800"`,
          'middle',
        ),
    ),
  }
}

// A person's own picture, cut round and laid over their badge. Only a
// picture that is plainly one is drawn (it comes from someone else); and
// where a surface draws no pictures inside a drawing, the badge under it
// still shows.
const isPicture = (picture: string | undefined): picture is string =>
  picture !== undefined && /^data:image\/(?:png|jpeg|gif|webp);base64,[A-Za-z0-9+/]+=*$/.test(picture)

const photo = (picture: string | undefined, cx: number, cy: number, r: number, id: string) =>
  !isPicture(picture)
    ? ''
    : `<clipPath id="${id}"><circle cx="${cx}" cy="${cy}" r="${r}"/></clipPath>` +
      `<image href="${picture}" x="${cx - r}" y="${cy - r}" width="${r * 2}" height="${r * 2}" preserveAspectRatio="xMidYMid slice" clip-path="url(#${id})"/>`

// Small line drawings for buttons, each in a 16 by 16 box.
const ICONS = {
  smile:
    '<circle cx="8" cy="8" r="6.2"/><path d="M5.6 9.6c.6 1 1.4 1.5 2.4 1.5s1.8-.5 2.4-1.5"/><path d="M6 6.6h.01M10 6.6h.01"/>',
  trash: '<path d="M3 4.8h10M6.3 4.8V3.2h3.4v1.6M4.4 4.8l.6 8h6l.6-8"/>',
  bell: '<path d="M8 2.4a3.4 3.4 0 0 0-3.4 3.4c0 2.9-1.4 3.9-1.4 4.9h9.6c0-1-1.4-2-1.4-4.9A3.4 3.4 0 0 0 8 2.4z"/><path d="M6.8 12.9a1.3 1.3 0 0 0 2.4 0"/>',
  bellOff:
    '<path d="M8 2.4a3.4 3.4 0 0 0-3.4 3.4c0 2.9-1.4 3.9-1.4 4.9h9.6c0-1-1.4-2-1.4-4.9A3.4 3.4 0 0 0 8 2.4z"/><path d="M6.8 12.9a1.3 1.3 0 0 0 2.4 0"/><path d="M2.6 2.6l10.8 10.8"/>',
  pencil: '<path d="M3 13l.6-2.9L10.7 3l2.3 2.3-7.1 7.1L3 13z"/>',
  plus: '<path d="M8 3.2v9.6M3.2 8h9.6"/>',
  people:
    '<circle cx="6" cy="6" r="2.3"/><path d="M2 13c0-2.2 1.8-3.6 4-3.6s4 1.4 4 3.6"/><path d="M10.6 4a2.2 2.2 0 0 1 0 4.2M11.8 9.7c1.4.5 2.2 1.7 2.2 3.3"/>',
  lock: '<rect x="3.6" y="7.2" width="8.8" height="6" rx="1.6"/><path d="M5.6 7.2V5.4a2.4 2.4 0 0 1 4.8 0v1.8"/>',
  hash: '<path d="M6.2 2.8l-1 10.4M10.8 2.8l-1 10.4M3 6h10.4M2.6 10H13"/>',
  x: '<path d="M4 4l8 8M12 4l-8 8"/>',
  shield: '<path d="M8 2.2l4.6 1.7v3.6c0 3-1.9 5.2-4.6 6.3-2.7-1.1-4.6-3.3-4.6-6.3V3.9z"/><path d="M6 8l1.5 1.5L10.2 6.600"/>',
  copy: '<rect x="5.4" y="5.4" width="7.6" height="7.6" rx="1.6"/><path d="M10.6 5.4V4.2A1.2 1.2 0 0 0 9.4 3H4.2A1.2 1.2 0 0 0 3 4.2v5.2a1.2 1.2 0 0 0 1.2 1.2h1.2"/>',
  up: '<path d="M4 9.8l4-4 4 4"/>',
  down: '<path d="M4 6.2l4 4 4-4"/>',
  chat: '<path d="M3 4.4A1.4 1.4 0 0 1 4.4 3h7.2A1.4 1.4 0 0 1 13 4.4v5.2a1.4 1.4 0 0 1-1.4 1.4H7l-3 2.4V11h-.6A1.4 1.4 0 0 1 3 9.6z"/>',
  hand: '<path d="M5.2 8.4V4.2a1 1 0 0 1 2 0v3.4V3.4a1 1 0 0 1 2 0v4.2V4.4a1 1 0 0 1 2 0v5.4c0 2.2-1.5 3.8-3.7 3.8-1.6 0-2.5-.7-3.3-2L3 9.600a1 1 0 0 1 1.700-1.000l.5.8"/>',
  door: '<path d="M9.500 3H4.400A1.400 1.400 0 0 0 3 4.400v7.200A1.400 1.400 0 0 0 4.400 13h5.100M7 8h6.200M11 5.600L13.400 8 11 10.400"/>',
  mic: '<path d="M8 2.4a2 2 0 0 0-2 2v3.4a2 2 0 0 0 4 0V4.400a2 2 0 0 0-2-2z"/><path d="M4.400 7.800a3.600 3.600 0 0 0 7.200 0M8 11.400v2.200"/>',
  gear: '<circle cx="8" cy="8" r="4.3"/><circle cx="8" cy="8" r="1.7"/><path d="M8 1.6v2.1M8 12.3v2.1M1.6 8h2.1M12.3 8h2.1M3.5 3.5L5 5M11 11l1.5 1.5M3.5 12.5L5 11M11 5l1.5-1.5"/>',
  check: '<rect x="2.6" y="2.6" width="10.8" height="10.8" rx="2.6"/><path d="M5.2 8.3l2 2 3.7-4.3"/>',
  box: '<rect x="2.6" y="2.6" width="10.8" height="10.8" rx="2.6"/>',
  sound: '<path d="M2.8 6.4H5l3.2-2.7v8.6L5 9.600H2.800z"/><path d="M10.4 6a2.900 2.900 0 0 1 0 4M12 4.400a5.200 5.200 0 0 1 0 7.200"/>',
  micOff:
    '<path d="M8 2.4a2 2 0 0 0-2 2v3.4a2 2 0 0 0 4 0V4.400a2 2 0 0 0-2-2z"/><path d="M4.400 7.800a3.600 3.600 0 0 0 7.200 0M8 11.400v2.200"/><path d="M2.600 2.600l10.800 10.800"/>',
} as const

export type IconName = keyof typeof ICONS

// How a button is drawn: `active` for the one that is on, `accent` for the
// main thing to do, `quiet` for one that should not draw the eye (a grey
// that reads on a light and on a dark page, as it has no pill behind it).
export type ChipLook = {
  icon?: IconName
  tone?: 'plain' | 'active' | 'accent' | 'quiet' | 'danger'
  /** A count drawn in a red dot at the end. */
  badge?: number
  /** A person's name: their initial is drawn in their color at the start. */
  person?: string
  /** Pulses in red, for something waiting to be read: a private message. */
  flash?: boolean
}

// A button's face: a pill with an optional icon, initial, words and count.
// The surface makes it pressable; this is only how it looks.
export const chip = (label: string, look: ChipLook = {}): Drawn => {
  const tone = look.tone ?? 'plain'
  const isFlash = look.flash === true
  // White on a filled pill: the one that is on, and the one that flashes.
  const isActive = tone === 'active' || isFlash
  const height = 34
  const middle = 17
  const size = 12.5
  let x = label === '' ? 9 : 12
  let body = ''

  if (look.person !== undefined) {
    body +=
      `<circle cx="${x + 8}" cy="${middle}" r="9" fill="${hueOf(look.person)}"/>` +
      words(initialOf(look.person), x + 8, middle + 3.6, 'font-size="10" font-weight="800" fill="#fff"', 'middle')
    x += 23
  }
  if (look.icon !== undefined) {
    const stroke = isActive
      ? 'stroke="#fff"'
      : tone === 'accent'
        ? 'stroke="#5865f2"'
        : tone === 'danger'
          ? 'stroke="#f23f43"'
          : tone === 'quiet'
            ? 'stroke="#80848e"'
            : 'class="line" stroke="#313338"'
    body += `<g transform="translate(${x} ${middle - 8})" fill="none" ${stroke} stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${ICONS[look.icon]}</g>`
    x += label === '' ? 16 : 21
  }
  if (label !== '') {
    const ink = isActive
      ? 'fill="#fff"'
      : tone === 'accent'
        ? 'fill="#5865f2"'
        : tone === 'danger'
          ? 'fill="#f23f43"'
          : tone === 'quiet'
            ? 'fill="#80848e"'
            : 'class="ink" fill="#313338"'
    body += words(label, x, middle + 4.4, `font-size="${size}" font-weight="600" ${ink}`)
    x += widthOf(label, size) * 1.06
  }
  if (look.badge !== undefined && look.badge > 0) {
    const count = look.badge > 99 ? '99+' : String(look.badge)
    const wide = Math.max(16, widthOf(count, 10) + 9)
    x += 6
    body +=
      `<rect x="${x}" y="${middle - 8}" width="${wide}" height="16" rx="8" fill="${isFlash ? '#fff' : '#f23f43'}"/>` +
      words(count, x + wide / 2, middle + 3.6, `font-size="10" font-weight="800" fill="${isFlash ? '#f23f43' : '#fff'}"`, 'middle')
    x += wide
  }
  const width = Math.ceil(x + (label === '' && look.badge === undefined ? 9 : 12))
  const pill = `x="0.75" y="3.75" width="${width - 1.5}" height="26.5" rx="13.25"`
  const face = isFlash
    ? `<rect ${pill} fill="#f23f43"><animate attributeName="opacity" values="1;0.4;1" dur="1.1s" repeatCount="indefinite"/></rect>`
    : isActive
    ? `<defs><linearGradient id="c" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#5865f2"/><stop offset="1" stop-color="#5865f2"/></linearGradient></defs><rect ${pill} fill="url(#c)"/>`
    : tone === 'quiet'
      ? ''
      : tone === 'accent'
        ? `<rect class="card" fill="#f2f3f5" ${pill} stroke="#5865f2" stroke-width="1.5"/>`
        : `<rect class="card edge" fill="#f2f3f5" stroke="#e1e2e4" ${pill} stroke-width="1"/>`

  return { width, height, svg: frame(width, height, face + body) }
}

// A sticker as the picker shows it: the drawing itself, small, with its
// name under it, so nobody has to guess what a name looks like.
export const tile = (art: string, caption: string): Drawn => {
  const width = 78
  const height = 86
  // The sticker's own document, placed and sized inside this one.
  const small = art.replace(/width="\d+" height="\d+"/, 'x="13" y="6" width="52" height="52"')

  return {
    width,
    height,
    svg: frame(
      width,
      height,
      `<rect class="card edge" fill="#f2f3f5" stroke="#e1e2e4" x="0.75" y="0.75" width="${width - 1.5}" height="${height - 6}" rx="12"/>` +
        small +
        words(caption, width / 2, 73, 'class="ink" fill="#313338" font-size="10.5" font-weight="600"', 'middle'),
    ),
  }
}

// A person's round badge and name on one line, with a quiet detail after it
// (a time, a status): the same heading a run of bubbles has.
export const nameplate = (name: string, detail: string, picture?: string): Drawn => {
  const hue = hueOf(name)
  const after = 40 + widthOf(name, 13) * 1.08
  const width = Math.ceil(after + (detail === '' ? 4 : 10 + widthOf(detail, 10.5) * 1.08 + 4))
  const height = 32

  return {
    width,
    height,
    svg: frame(
      width,
      height,
      `<circle cx="15" cy="16" r="15" fill="${hue}"/>` +
        words(initialOf(name), 15, 21, 'font-size="14" font-weight="800" fill="#fff"', 'middle') +
        photo(picture, 15, 16, 15, 'face') +
        words(name, 40, 21, `font-size="13" font-weight="700" fill="${hue}"`) +
        (detail === '' ? '' : words(detail, after + 10, 21, 'class="soft" fill="#6d6f78" font-size="10.5"')),
    ),
  }
}

// One message as a run of messages draws it: its words, whether its author
// rewrote it, and the message it answers, if any.
export type FlatMessage = {
  text: string
  isEdited: boolean
  quote?: { name: string; text: string }
}

// A stretch of words in one style.
type Run = { text: string; isBold: boolean; isItalic: boolean; isStruck: boolean; isCode: boolean }

// **bold**, *italic*, ~~struck~~ and `code`, as people type them in chat.
const runsOf = (text: string): Run[] => {
  const runs: Run[] = []
  const plain = (part: string) => {
    if (part !== '') runs.push({ text: part, isBold: false, isItalic: false, isStruck: false, isCode: false })
  }
  let from = 0
  for (const found of text.matchAll(/\*\*([^*\n]+)\*\*|~~([^~\n]+)~~|`([^`\n]+)`|\*([^*\n]+)\*/g)) {
    const at = found.index ?? 0
    plain(text.slice(from, at))
    runs.push({
      text: found[1] ?? found[2] ?? found[3] ?? found[4] ?? '',
      isBold: found[1] !== undefined,
      isStruck: found[2] !== undefined,
      isCode: found[3] !== undefined,
      isItalic: found[4] !== undefined,
    })
    from = at + found[0].length
  }
  plain(text.slice(from))

  return runs
}

const runWidth = (run: Run, text: string, size: number) =>
  run.isCode ? [...text].length * size * 0.62 : widthOf(text, size) * (run.isBold ? 1.07 : 1)

// One paragraph laid out in rows no wider than `max`, each row a list of
// styled pieces. Breaks at spaces; a word wider than a row is cut.
const rowsOf = (text: string, max: number, size: number): Run[][] => {
  const rows: Run[][] = [[]]
  let used = 0
  const push = (run: Run, piece: string) => {
    const row = rows[rows.length - 1] ?? []
    const last = row[row.length - 1]
    if (
      last !== undefined &&
      last.isBold === run.isBold &&
      last.isItalic === run.isItalic &&
      last.isStruck === run.isStruck &&
      last.isCode === run.isCode
    ) {
      last.text += piece
    } else {
      row.push({ ...run, text: piece })
    }
    used += runWidth(run, piece, size)
  }
  const wrap = () => {
    rows.push([])
    used = 0
  }
  for (const run of runsOf(text)) {
    for (const piece of run.text.split(/(\s+)/)) {
      if (piece === '') continue
      if (/^\s+$/.test(piece)) {
        // A space at the start of a row is dropped.
        if (used > 0) push(run, ' ')
        continue
      }
      let rest = piece
      if (used > 0 && used + runWidth(run, rest, size) > max) wrap()
      while (runWidth(run, rest, size) > max) {
        const letters = [...rest]
        let cut = letters.length
        while (cut > 1 && runWidth(run, letters.slice(0, cut).join(''), size) > max) cut -= 1
        push(run, letters.slice(0, cut).join(''))
        wrap()
        rest = letters.slice(cut).join('')
      }
      push(run, rest)
    }
  }

  return rows
}

// What one message is made of, top to bottom: ordinary paragraphs and
// fenced blocks of code.
type Block = { kind: 'text'; rows: Run[][] } | { kind: 'code'; rows: string[] }

const MONO = "ui-monospace, 'Cascadia Mono', Consolas, Menlo, monospace"

const blocksOf = (text: string, max: number): Block[] => {
  const blocks: Block[] = []
  text.split('```').forEach((part, at) => {
    if (at % 2 === 1) {
      // Code keeps its own lines; one too long for the panel is cut onto the next.
      const perRow = Math.max(8, Math.floor((max - 20) / (12 * 0.62)))
      const rows: string[] = []
      for (const line of part.replace(/^[a-z0-9+#-]*\n/i, '').replace(/\n$/, '').split('\n')) {
        const letters = [...line.replace(/\t/g, '  ')]
        if (letters.length === 0) rows.push('')
        for (let i = 0; i < letters.length; i += perRow) rows.push(letters.slice(i, i + perRow).join(''))
      }
      if (rows.length > 0) blocks.push({ kind: 'code', rows })

      return
    }
    const rows = part
      .replace(/^\n+|\n+$/g, '')
      .split('\n')
      .flatMap(line => (line === '' ? [[]] : rowsOf(line, max, 13.5)))
    if (part.trim() !== '') blocks.push({ kind: 'text', rows })
  })

  return blocks
}

const TALL = 20
const CODE_TALL = 17

// How tall one message draws, in pixels: what `flat` adds up, for fitting
// the list before it is drawn.
const tallOf = (message: FlatMessage, max: number) =>
  (message.quote === undefined ? 0 : 18) +
  blocksOf(message.text, max).reduce(
    (sum, block) => sum + (block.kind === 'code' ? block.rows.length * CODE_TALL + 16 : block.rows.length * TALL),
    0,
  ) +
  3

// How many rows of the panel one message takes, near enough to fit by.
export const flatLines = (width: number, text: string, isReply = false) =>
  Math.ceil(tallOf({ text, isEdited: false, ...(isReply ? { quote: { name: '', text: '' } } : {}) }, Math.max(120, width - 56)) / TALL)

// One person's run of messages the way Discord lays them out: a round badge,
// the name and time on one line, the words under it with no bubble. A run
// that mentions the reader is washed in yellow with a bar at its edge.
export const flat = (
  width: number,
  name: string,
  time: string,
  messages: readonly FlatMessage[],
  isCall: boolean,
  picture?: string,
  // 'body' draws the words alone, from the left edge: the face and the
  // name are then drawn apart (`flatFace`, `flatHead`), each to be pressed.
  part: 'all' | 'body' = 'all',
): Drawn => {
  const hue = hueOf(name)
  const isBody = part === 'body'
  const left = isBody ? 0 : 46
  const most = Math.max(120, width - left - 10)
  let y = isBody ? 14 : 34
  let body = ''
  for (const message of messages) {
    if (message.quote !== undefined) {
      // The message this one answers, as one dim line with a bar before it.
      let said = `${message.quote.name}: ${message.quote.text.replace(/\s+/g, ' ')}`
      while (said.length > 8 && widthOf(said, 11) > most - 16) said = `${[...said].slice(0, -4).join('')}...`
      body +=
        `<rect x="${left}" y="${y - 12}" width="2.5" height="13" rx="1.25" fill="#5865f2"/>` +
        words(said, left + 9, y - 2, 'class="soft" fill="#6d6f78" font-size="11" font-style="italic"')
      y += 18
    }
    const blocks = blocksOf(message.text, most)
    blocks.forEach((block, at) => {
      if (block.kind === 'code') {
        const tall = block.rows.length * CODE_TALL + 10
        body += `<rect class="card edge" fill="#f2f3f5" stroke="#e1e2e4" x="${left}" y="${y - 13}" width="${most}" height="${tall}" rx="6"/>`
        block.rows.forEach((row, i) => {
          body += `<text x="${left + 10}" y="${y + 3 + i * CODE_TALL}" xml:space="preserve" class="ink" fill="#313338" font-family="${MONO}" font-size="12">${esc(row)}</text>`
        })
        y += tall + 6

        return
      }
      block.rows.forEach((row, i) => {
        const spans = row
          .map(run => {
            const style =
              (run.isBold ? ' font-weight="700"' : '') +
              (run.isItalic ? ' font-style="italic"' : '') +
              (run.isStruck ? ' text-decoration="line-through"' : '') +
              (run.isCode ? ` font-family="${MONO}" font-size="12.5"` : '')

            return `<tspan${style}>${esc(run.text)}</tspan>`
          })
          .join('')
        body += `<text x="${left}" y="${y}" xml:space="preserve" class="ink" fill="#313338" font-size="13.5">${spans}</text>`
        const isLast = at === blocks.length - 1 && i === block.rows.length - 1
        if (isLast && message.isEdited) {
          const wide = row.reduce((sum, run) => sum + runWidth(run, run.text, 13.5), 0)
          body += words('(edited)', left + wide * 1.04 + 6, y, 'class="soft" fill="#6d6f78" font-size="10"')
        }
        y += TALL
      })
    })
    y += 3
  }
  const height = Math.max(isBody ? 20 : 40, y - TALL + 9)

  if (isBody) {
    return {
      width,
      height,
      svg: frame(
        width,
        height,
        (isCall
          ? `<rect x="0" y="0" width="${width}" height="${height}" rx="6" fill="#f0b232" fill-opacity="0.14"/>`
          : '') + body,
      ),
    }
  }

  return {
    width,
    height,
    svg: frame(
      width,
      height,
      (isCall
        ? `<rect x="0" y="0" width="${width}" height="${height}" rx="6" fill="#f0b232" fill-opacity="0.12"/><rect x="0" y="0" width="3" height="${height}" rx="1.5" fill="#f0b232"/>`
        : '') +
        `<circle cx="20" cy="19" r="15" fill="${hue}"/>` +
        words(initialOf(name), 20, 24, 'font-size="14" font-weight="800" fill="#fff"', 'middle') +
        photo(picture, 20, 19, 15, 'face') +
        words(name, left, 15, `font-size="13.5" font-weight="700" fill="${hue}"`) +
        words(time, left + 8 + widthOf(name, 13.5) * 1.08, 15, 'class="soft" fill="#6d6f78" font-size="10.5"') +
        body,
    ),
  }
}

// How wide the face beside a run of messages is: its words start after it.
export const FACE_WIDE = 46

// The round face beside a run of messages, on its own, so pressing it can
// open that person's profile.
export const flatFace = (name: string, picture?: string): Drawn => ({
  width: FACE_WIDE,
  height: 38,
  svg: frame(
    FACE_WIDE,
    38,
    `<circle cx="20" cy="19" r="15" fill="${hueOf(name)}"/>` +
      words(initialOf(name), 20, 24, 'font-size="14" font-weight="800" fill="#fff"', 'middle') +
      photo(picture, 20, 19, 15, 'face'),
  ),
})

// The name and time over a run of messages, on their own, to be pressed too.
// `tag` marks who runs the lobby or moderates it: a small label after the time.
export const flatHead = (name: string, time: string, tag?: string): Drawn => {
  const after = widthOf(name, 13.5) * 1.08
  const timeEnd = after + 8 + widthOf(time, 10.5) * 1.08
  const tagWide = tag === undefined ? 0 : Math.ceil(widthOf(tag, 8.5) * 1.12 + 10)
  const width = Math.ceil(timeEnd + (tag === undefined ? 0 : 7 + tagWide) + 6)

  return {
    width,
    height: 20,
    svg: frame(
      width,
      20,
      words(name, 0, 15, `font-size="13.5" font-weight="700" fill="${hueOf(name)}"`) +
        words(time, after + 8, 15, 'class="soft" fill="#6d6f78" font-size="10.5"') +
        (tag === undefined
          ? ''
          : `<rect x="${timeEnd + 7}" y="4" width="${tagWide}" height="13" rx="4" fill="#5865f2"/>` +
            words(tag, timeEnd + 7 + tagWide / 2, 13.6, 'font-size="8.5" font-weight="800" fill="#fff"', 'middle')),
    ),
  }
}

// A small icon to press beside a name: the trash can that takes a message back.
export const flatTool = (icon: IconName, tone: 'quiet' | 'danger' = 'quiet'): Drawn => ({
  width: 24,
  height: 20,
  svg: frame(
    24,
    20,
    `<g transform="translate(5 2.5) scale(0.9)" fill="none" stroke="${tone === 'danger' ? '#f23f43' : '#80848e'}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${ICONS[icon]}</g>`,
  ),
})

// A GIF, held as a picture: fitted inside the room given, its corners
// rounded. Until its picture has arrived, a card that says what is coming.
export const gifArt = (
  picture: string | undefined,
  wide: number,
  tall: number,
  maxWide: number,
  maxTall: number,
): Drawn => {
  const scale = Math.min(maxTall / Math.max(1, tall), maxWide / Math.max(1, wide), 1.6)
  const width = Math.max(24, Math.round(wide * scale))
  const height = Math.max(24, Math.round(tall * scale))

  return {
    width,
    height,
    svg: frame(
      width,
      height,
      isPicture(picture)
        ? `<clipPath id="g"><rect width="${width}" height="${height}" rx="8"/></clipPath>` +
            `<image href="${picture}" width="${width}" height="${height}" preserveAspectRatio="xMidYMid slice" clip-path="url(#g)"/>`
        : `<rect class="card edge" fill="#f2f3f5" stroke="#e1e2e4" x="0.75" y="0.75" width="${width - 1.5}" height="${height - 1.5}" rx="8"/>` +
            words('GIF', width / 2, height / 2 + 5, 'class="soft" fill="#6d6f78" font-size="13" font-weight="800"', 'middle'),
    ),
  }
}

// A person's picture at full size, for their profile: a rounded square,
// their initial on their own color where they have no picture.
export const portrait = (name: string, picture: string | undefined, size: number): Drawn => ({
  width: size,
  height: size,
  svg: frame(
    size,
    size,
    `<rect x="0" y="0" width="${size}" height="${size}" rx="18" fill="${hueOf(name)}"/>` +
      words(initialOf(name), size / 2, size / 2 + size * 0.17, `font-size="${Math.round(size * 0.48)}" font-weight="800" fill="#fff"`, 'middle') +
      (isPicture(picture)
        ? `<clipPath id="whole"><rect x="0" y="0" width="${size}" height="${size}" rx="18"/></clipPath>` +
          `<image href="${picture}" x="0" y="0" width="${size}" height="${size}" preserveAspectRatio="xMidYMid slice" clip-path="url(#whole)"/>`
        : ''),
  ),
})

// "Someone is typing": three dots that bounce in turn, and who it is.
export const typingDots = (label: string): Drawn => {
  const width = Math.ceil(52 + widthOf(label, 11.5) * 1.06 + 6)
  const height = 24
  const dot = (cx: number, begin: string) =>
    `<circle class="soft" fill="#6d6f78" cx="${cx}" cy="13" r="2.8"><animate attributeName="cy" values="13;8.5;13;13" keyTimes="0;0.25;0.5;1" dur="1.1s" begin="${begin}" repeatCount="indefinite"/></circle>`

  return {
    width,
    height,
    svg: frame(
      width,
      height,
      '<rect class="card" fill="#f2f3f5" x="0" y="3" width="42" height="20" rx="10"/>' +
        dot(11, '0s') +
        dot(21, '0.15s') +
        dot(31, '0.3s') +
        words(label, 50, 17, 'class="soft" fill="#6d6f78" font-size="11.5" font-weight="600"'),
    ),
  }
}

// A link shown as a card: the site, and where on it, read from the address
// alone. Nothing is fetched, so a link someone posts never makes this
// person's machine call out to it.
export const linkCard = (width: number, url: string): Drawn => {
  let host = url
  let path = ''
  try {
    const parsed = new URL(url)
    host = parsed.host.replace(/^www\./, '')
    path = `${parsed.pathname}${parsed.search}`.replace(/\/$/, '')
  } catch {
    // Not an address a URL can read: shown as written.
  }
  const wide = Math.max(180, Math.min(width - 46, 380))
  const height = 50
  const room = wide - 58
  let where = path === '' ? 'Open link' : path
  while (where.length > 4 && widthOf(where, 11) > room) where = `${[...where].slice(0, -4).join('')}...`
  let site = host
  while (site.length > 4 && widthOf(site, 12.5) > room - 18) site = `${[...site].slice(0, -4).join('')}...`

  return {
    width: wide,
    height,
    svg: frame(
      wide,
      height,
      `<rect class="card edge" fill="#f2f3f5" stroke="#e1e2e4" x="0.75" y="0.75" width="${wide - 1.5}" height="${height - 1.5}" rx="8"/>` +
        `<rect x="0.75" y="8" width="3.5" height="${height - 16}" rx="1.75" fill="#5865f2"/>` +
        `<circle cx="26" cy="25" r="12" fill="${hueOf(host)}"/>` +
        words(initialOf(host), 26, 29.5, 'font-size="12" font-weight="800" fill="#fff"', 'middle') +
        words(site, 46, 22, 'class="ink" fill="#313338" font-size="12.5" font-weight="700"') +
        words(where, 46, 38, 'class="soft" fill="#6d6f78" font-size="11"') +
        `<g transform="translate(${wide - 24} 9)" fill="none" stroke="#5865f2" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M5 3h8v8M13 3L4 12"/></g>`,
    ),
  }
}

// Who is in a voice call, in one row: each person's badge and name, a green
// ring that glows around whoever is speaking, a struck microphone by whoever
// is muted.
export const voiceRow = (
  width: number,
  people: readonly { name: string; isMuted: boolean; isSpeaking: boolean; picture?: string }[],
): Drawn => {
  const height = 34
  let x = 5
  let body = ''
  let shown = 0
  for (const person of people) {
    const wide = 30 + widthOf(person.name, 12) * 1.06 + (person.isMuted ? 20 : 0) + 14
    if (x + wide > width - 40 && shown > 0) break
    const hue = hueOf(person.name)
    body +=
      (person.isSpeaking
        ? `<circle cx="${x + 13}" cy="17" r="13" fill="#23a55a" opacity="0.4"><animate attributeName="r" values="12;17;12" dur="1.1s" repeatCount="indefinite"/><animate attributeName="opacity" values="0.5;0.08;0.5" dur="1.1s" repeatCount="indefinite"/></circle>` +
          `<circle cx="${x + 13}" cy="17" r="13.500" fill="none" stroke="#23a55a" stroke-width="2.500"/>`
        : '') +
      `<circle cx="${x + 13}" cy="17" r="11" fill="${hue}"/>` +
      words(initialOf(person.name), x + 13, 21, 'font-size="11" font-weight="800" fill="#fff"', 'middle') +
      photo(person.picture, x + 13, 17, 11, `face${shown}`) +
      words(
        person.name,
        x + 30,
        21,
        person.isSpeaking
          ? 'fill="#23a55a" font-size="12" font-weight="700"'
          : 'class="ink" fill="#313338" font-size="12" font-weight="600"',
      ) +
      (person.isMuted
        ? `<g transform="translate(${x + 32 + widthOf(person.name, 12) * 1.06} 9)" fill="none" stroke="#f23f43" stroke-width="1.500" stroke-linecap="round" stroke-linejoin="round">${ICONS.micOff}</g>`
        : '')
    x += wide
    shown += 1
  }
  if (shown < people.length) {
    body += words(`+${people.length - shown}`, x + 2, 21, 'class="soft" fill="#6d6f78" font-size="12" font-weight="600"')
  }

  return { width, height, svg: frame(width, height, body) }
}
