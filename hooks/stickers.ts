// Animated stickers and caption cards, drawn as SVG where the surface can
// (the desktop app animates them); elsewhere their words stand in.
//
// Every drawing here is the mod's own. The only text from another person
// that reaches an SVG is a caption, and it is escaped first.

export type Art = { alt: string; svg: string }

const SIZE = 96

const frame = (body: string, width = SIZE, height = SIZE) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">${body}</svg>`

const spin = (values: string, dur: string, type = 'rotate') =>
  `<animateTransform attributeName="transform" type="${type}" values="${values}" dur="${dur}" repeatCount="indefinite"/>`

const pulse = (attribute: string, values: string, dur: string, begin = '0s') =>
  `<animate attributeName="${attribute}" values="${values}" dur="${dur}" begin="${begin}" repeatCount="indefinite"/>`

const label = (text: string, y: number, fill: string, size = 13) =>
  `<text x="48" y="${y}" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-weight="900" font-size="${size}" fill="${fill}">${text}</text>`

const confetti = ['#ff5d73', '#ffd23f', '#3ddc97', '#4dabf7', '#b197fc', '#ff922b']
  .map((fill, i) => {
    const x = 10 + i * 15
    const dur = 1.2 + (i % 3) * 0.4

    return `<rect x="${x}" y="-8" width="6" height="9" rx="1" fill="${fill}">${pulse('y', '-10;100', `${dur}s`, `${i * 0.15}s`)}${spin(`0 ${x + 3} 40;360 ${x + 3} 40`, `${dur}s`)}</rect>`
  })
  .join('')

export const STICKERS: Readonly<Record<string, Art>> = {
  wave: {
    alt: 'waves hello',
    svg: frame(
      `<circle cx="42" cy="54" r="26" fill="#ffd23f"/>` +
        `<circle cx="33" cy="48" r="3.5" fill="#3a2a00"/><circle cx="51" cy="48" r="3.5" fill="#3a2a00"/>` +
        `<path d="M30 60 Q42 72 54 60" stroke="#3a2a00" stroke-width="3.5" fill="none" stroke-linecap="round"/>` +
        `<g>${spin('-18 74 52;22 74 52;-18 74 52', '0.7s')}<rect x="68" y="16" width="14" height="34" rx="7" fill="#ffb703"/><rect x="64" y="26" width="6" height="16" rx="3" fill="#ffb703"/></g>`,
    ),
  },
  party: {
    alt: 'party time',
    svg: frame(
      confetti +
        `<g>${spin('-6 48 80;6 48 80;-6 48 80', '0.5s')}<path d="M30 92 L48 44 L66 92 Z" fill="#b197fc"/><path d="M36 76 L60 76 M40 64 L56 64" stroke="#fff" stroke-width="4"/></g>` +
        label('PARTY', 18, '#ff5d73'),
    ),
  },
  rocket: {
    alt: 'ship it',
    svg: frame(
      `<g>${spin('0 6;0 -4;0 6', '0.9s', 'translate')}` +
        `<path d="M48 8 C62 22 64 44 60 60 L36 60 C32 44 34 22 48 8 Z" fill="#e9ecef"/>` +
        `<circle cx="48" cy="34" r="7" fill="#4dabf7" stroke="#495057" stroke-width="2"/>` +
        `<path d="M36 50 L24 66 L38 60 Z M60 50 L72 66 L58 60 Z" fill="#ff5d73"/>` +
        `<path d="M40 60 L48 84 L56 60 Z" fill="#ffd23f">${pulse('d', 'M40 60 L48 84 L56 60 Z;M40 60 L48 72 L56 60 Z;M40 60 L48 84 L56 60 Z', '0.25s')}</path></g>` +
        label('SHIP IT', 94, '#4dabf7', 12),
    ),
  },
  fire: {
    alt: 'this is fire',
    svg: frame(
      `<g>${spin('1 1;1.08 1.12;1 1', '0.6s', 'scale')}` +
        `<path d="M46 86 C22 82 20 58 34 44 C34 54 40 54 40 46 C40 32 50 24 48 10 C66 22 74 42 68 60 C72 56 72 50 72 48 C82 66 70 84 46 86 Z" fill="#ff922b"/>` +
        `<path d="M46 84 C34 80 34 66 42 58 C44 64 48 62 48 54 C58 62 62 78 46 84 Z" fill="#ffd23f">${pulse('opacity', '1;0.6;1', '0.4s')}</path></g>`,
    ),
  },
  plus1: {
    alt: '+1',
    svg: frame(
      `<g>${spin('0 8;0 -6;0 8', '0.6s', 'translate')}<circle cx="48" cy="48" r="34" fill="#3ddc97"/>` +
        `<text x="48" y="61" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-weight="900" font-size="36" fill="#fff">+1</text></g>`,
    ),
  },
  lgtm: {
    alt: 'LGTM',
    svg: frame(
      `<g>${spin('-12 48 48;-8 48 48;-12 48 48', '1.4s')}` +
        `<rect x="10" y="28" width="76" height="40" rx="6" fill="none" stroke="#2f9e44" stroke-width="5">${pulse('opacity', '1;0.55;1', '1.4s')}</rect>` +
        `<text x="48" y="58" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-weight="900" font-size="26" fill="#2f9e44">LGTM</text></g>`,
    ),
  },
  bug: {
    alt: 'found a bug',
    svg: frame(
      `<g>${spin('-4 0;4 0;-4 0', '0.35s', 'translate')}` +
        `<path d="M30 44 L14 34 M30 54 L12 54 M30 64 L14 74 M66 44 L82 34 M66 54 L84 54 M66 64 L82 74" stroke="#495057" stroke-width="4" stroke-linecap="round"/>` +
        `<ellipse cx="48" cy="56" rx="20" ry="24" fill="#e03131"/><circle cx="48" cy="30" r="11" fill="#495057"/>` +
        `<path d="M48 36 L48 80" stroke="#7a1010" stroke-width="3"/><circle cx="40" cy="52" r="4" fill="#7a1010"/><circle cx="56" cy="62" r="4" fill="#7a1010"/></g>` +
        label('BUG', 14, '#e03131'),
    ),
  },
  coffee: {
    alt: 'coffee break',
    svg: frame(
      [30, 44, 58]
        .map(
          (x, i) =>
            `<path d="M${x} 36 q6 -8 0 -16 q-6 -8 0 -16" stroke="#adb5bd" stroke-width="3.5" fill="none" stroke-linecap="round">${pulse('opacity', '0;1;0', '1.6s', `${i * 0.4}s`)}${spin('0 6;0 -6', '1.6s', 'translate')}</path>`,
        )
        .join('') +
        `<path d="M18 44 H70 V70 a14 14 0 0 1 -14 14 H32 a14 14 0 0 1 -14 -14 Z" fill="#f1f3f5"/>` +
        `<path d="M70 50 h6 a9 9 0 0 1 0 18 h-6" stroke="#f1f3f5" stroke-width="6" fill="none"/>` +
        `<rect x="22" y="48" width="44" height="8" rx="2" fill="#7b4a1e"/>`,
    ),
  },
  wfm: {
    alt: 'works on my machine',
    svg: frame(
      `<rect x="6" y="20" width="84" height="56" rx="8" fill="#1c7ed6"/>` +
        `<rect x="6" y="20" width="84" height="56" rx="8" fill="#fff" opacity="0">${pulse('opacity', '0;0.25;0', '1.2s')}</rect>` +
        label('WORKS ON', 44, '#fff', 13) +
        label('MY MACHINE', 62, '#ffd23f', 12),
    ),
  },
}

export const STICKER_NAMES = Object.keys(STICKERS)

const escapeXml = (text: string) =>
  text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
    // Control characters have no place in XML.
    .replace(/[\u0000-\u001f\u007f]/g, ' ')

const caption = (text: string, y: number) => {
  const words = escapeXml(text.toUpperCase().slice(0, 28))
  const size = Math.max(11, Math.min(22, Math.floor(300 / Math.max(8, text.length))))

  return `<text x="110" y="${y}" text-anchor="middle" font-family="Impact, Arial Black, Arial, sans-serif" font-weight="900" font-size="${size}" fill="#fff" stroke="#000" stroke-width="3" paint-order="stroke">${words}</text>`
}

// A caption card in the classic two-line shape: the person's words over a
// moving backdrop.
export const memeOf = (text: string): Art | undefined => {
  const found = /^:meme:\s*([\s\S]+)$/i.exec(text.trim())
  if (found === null) return undefined
  const [top = '', bottom = ''] = (found[1] ?? '').split('|').map(part => part.trim())
  if (top === '' && bottom === '') return undefined

  return {
    alt: [top, bottom].filter(part => part !== '').join(' / '),
    svg: frame(
      `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#7048e8"/><stop offset="1" stop-color="#f03e3e"/>` +
        `<animateTransform attributeName="gradientTransform" type="rotate" values="0 .5 .5;360 .5 .5" dur="6s" repeatCount="indefinite"/></linearGradient></defs>` +
        `<rect width="220" height="120" rx="8" fill="url(#g)"/>` +
        `<circle cx="110" cy="60" r="20" fill="#fff" opacity="0.12">${pulse('r', '16;30;16', '2s')}</circle>` +
        (top === '' ? '' : caption(top, 30)) +
        (bottom === '' ? '' : caption(bottom, 106)),
      220,
      120,
    ),
  }
}

// The art a whole message stands for: `:name:` for a sticker, `:meme: top |
// bottom` for a caption card; anything else is plain words.
export const artOf = (text: string): Art | undefined => {
  const name = /^:([a-z0-9]+):$/.exec(text.trim())?.[1]

  return (name !== undefined ? STICKERS[name] : undefined) ?? memeOf(text)
}
