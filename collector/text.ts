// Text helpers shared by the readers and the filters.

const ENTITIES: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
  iexcl: '¡', iquest: '¿', laquo: '«', raquo: '»', ordm: 'º', ordf: 'ª', deg: '°',
  ndash: '–', mdash: '—', hellip: '…', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”',
};
/** Accented letters (&eacute;, &ntilde;, &Uuml;…): the letter plus a combining mark. */
const MARKS: Record<string, string> = { acute: '\u0301', grave: '\u0300', circ: '\u0302', tilde: '\u0303', uml: '\u0308' };
const accented = (name: string): string | undefined => {
  const m = /^([a-z])(acute|grave|circ|tilde|uml)$/i.exec(name);
  return m ? `${m[1]}${MARKS[m[2]!.toLowerCase()]}`.normalize('NFC') : undefined;
};

export function decodeEntities(s: string): string {
  return s.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, code: string) => {
    if (code[0] === '#') {
      const n = code[1] === 'x' || code[1] === 'X' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(n) ? String.fromCodePoint(n) : m;
    }
    return ENTITIES[code.toLowerCase()] ?? accented(code) ?? m;
  });
}

/** HTML fragment to plain text: line breaks kept as spaces, tags removed, spaces collapsed. */
export function htmlToText(html: string): string {
  return decodeEntities(html.replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

/** Lowercase, no accents, only letters and digits separated by single spaces, padded with spaces. */
export function fold(s: string): string {
  const plain = s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  return ` ${plain} `;
}

/** Position of a whole-word phrase in folded text, or -1. */
export function findPhrase(foldedText: string, phrase: string): number {
  return foldedText.indexOf(fold(phrase));
}

/** Longest body passed on to the AI: the lead carries what, where and when, and the AI quota is the limit of each run. */
export const BODY_MAX = 2000;

const INLINE_TAGS = /<\/?(?:a|b|strong|em|i|span|u|mark|small|sup|sub)\b[^>]*>/gi;
/** WordPress RSS footer: "La entrada <título> se publicó primero en <medio>." */
const WORDPRESS_FOOTER = /\s*La entrada .+? se publicó primero en .*$/;

/** Article HTML to the plain text given to the AI: inline tags joined, WordPress footer removed, capped at BODY_MAX. */
export function bodyText(html: string): string {
  const text = htmlToText(html.replace(INLINE_TAGS, '')).replace(WORDPRESS_FOOTER, '');
  if (text.length <= BODY_MAX) return text;
  const cut = text.slice(0, BODY_MAX);
  const space = cut.lastIndexOf(' ');
  return `${space > 0 ? cut.slice(0, space) : cut}…`;
}
