/*
 * SPDX-FileCopyrightText: Copyright (c) 2025-2026 Max Trunnikov
 * SPDX-License-Identifier: MIT
 */

const {GAP} = require('./tokens')

/**
 * The named XML entities the source may spell a character with.
 * @type {{[name: string]: string}}
 */
const NAMED = {lt: '<', gt: '>', amp: '&', quot: '"', apos: '\''}

/**
 * The two spellings XML gives a numeric character reference, each beside the
 * base its digits are read in. The `x` is lower case alone, so a `&#X41;` is a
 * reference nothing places.
 * @type {Array.<{spelling: RegExp, base: number}>}
 */
const NUMBERED = [
  {spelling: /^#([0-9]+)$/, base: 10},
  {spelling: /^#x([0-9a-fA-F]+)$/, base: 16},
]

/**
 * The highest code point there is, past which a reference stands for no
 * character at all and answers as one nothing places rather than throwing.
 * @type {number}
 */
const HIGHEST = 0x10FFFF

/**
 * The byte order mark, which `parted` holds aside.
 * @type {string}
 */
const MARK = '\uFEFF'

/**
 * The mark the text opens with, and the text behind it. XML admits a byte order
 * mark in front of the declaration as a signature of the encoding, so no
 * position is counted in it and a rewritten file opens on it again rather than
 * losing three bytes to a tidy-up. Only a leading one: further in, the
 * character is a legal ZERO WIDTH NO-BREAK SPACE (#877).
 * @param {string} text - Source text as it was read
 * @return {{mark: string, text: string}} - The mark, and the text behind it
 */
const parted = function(text) {
  let read = {mark: '', text: text}
  if (text.startsWith(MARK)) {
    read = {mark: MARK, text: text.slice(MARK.length)}
  }
  return read
}

/**
 * The three spellings of a line ending XML 1.0 §2.11 recognises, which a parser
 * counts alike when it numbers lines — so a walk that honours only `\n` would
 * disagree with the line a node reports itself on.
 * @type {RegExp}
 */
const ENDINGS = /\r\n|\r|\n/g

/**
 * The text indexed most recently and where its lines begin. Positions are
 * asked for one source at a time — every defect in a file, then every fix in
 * it — so remembering the last one spares the rescan without keeping any
 * earlier source alive, which a table of every text ever seen would do to an
 * embedder linting a buffer per keystroke (#336).
 * @type {{text: ?string, offsets: Array.<number>}}
 */
const LAST = {text: null, offsets: []}

/**
 * The offset each line of the given text starts at, computed once per text.
 * @param {string} text - Source text
 * @return {Array.<number>} - Zero-based offset of every line's first character
 */
const starts = function(text) {
  if (LAST.text !== text) {
    LAST.text = text
    LAST.offsets = [0].concat(
      [...text.matchAll(ENDINGS)].map((end) => end.index + end[0].length),
    )
  }
  return LAST.offsets
}

/**
 * Absolute offset in a text of a one-based line and column.
 * @param {string} text - Source text
 * @param {number} line - One-based line number
 * @param {number} col - One-based column number
 * @return {number} - Zero-based offset into the text
 */
const offsetAt = function(text, line, col) {
  return starts(text)[line - 1] + col - 1
}

/**
 * The one-based line and column of an absolute offset, which is the reverse of
 * {@link offsetAt} and the shape a defect is reported in.
 * @param {string} text - Source text
 * @param {number} at - Zero-based offset into the text
 * @return {{line: number, pos: number}} - Where that offset stands
 */
const placeAt = function(text, at) {
  const lines = starts(text)
  let line = 0
  while (line + 1 < lines.length && lines[line + 1] <= at) {
    line += 1
  }
  return {line: line + 1, pos: at - lines[line] + 1}
}

/**
 * The character a reference between the `&` and the `;` stands for: one of the
 * five names XML predefines, or the code point a numeric one numbers, decimal
 * or hexadecimal. A reference this cannot place answers `undefined`, so a
 * match over it fails rather than standing on a character nobody wrote (#983).
 * @param {string} name - The text between the `&` and the `;`
 * @return {(string|undefined)} - The character it stands for, or undefined
 */
const referenced = function(name) {
  let read = NAMED[name]
  for (const numbered of NUMBERED) {
    const digits = name.match(numbered.spelling)
    if (digits !== null) {
      const code = parseInt(digits[1], numbered.base)
      if (code <= HIGHEST) {
        read = String.fromCodePoint(code)
      }
    }
  }
  return read
}

/**
 * The decoded character at a raw offset and the offset just past it. A
 * reference reads as the character `referenced` places it at, and a line
 * ending as the `\n` a parser turns it into, so a CRLF source is one character
 * two offsets wide. A reference nothing closes yields `undefined`, so a match
 * over it fails and the caller backs off.
 * @param {string} content - Raw source text
 * @param {number} at - Zero-based offset to read from
 * @return {[(string|undefined), number]} - The decoded character (or undefined)
 *  and the next raw offset
 */
const character = function(content, at) {
  let read = [content[at], at + 1]
  if (content[at] === '&') {
    const closing = content.indexOf(';', at)
    read = [undefined, at + 1]
    if (closing >= 0) {
      read = [referenced(content.slice(at + 1, closing)), closing + 1]
    }
  } else if (content[at] === '\r') {
    read = ['\n', at + 1]
    if (content[at + 1] === '\n') {
      read = ['\n', at + 2]
    }
  }
  return read
}

/**
 * The raw offset reached after skipping that many decoded characters, so an
 * offset into a parsed value maps back to its true place even when an entity
 * ahead of it is several characters wide. Where the span holds no `&` and no
 * `\r` the answer is the count itself, the first wide one always sitting
 * inside it. A count below zero answers `at`.
 * @param {string} content - Raw source text
 * @param {number} at - Zero-based offset to start from
 * @param {number} count - Number of decoded characters to skip
 * @return {number} - The raw offset after `count` decoded characters
 */
const skip = function(content, at, count) {
  const ahead = content.slice(at, at + count)
  let raw = at + count
  if (count < 0 || ahead.includes('&') || ahead.includes('\r')) {
    raw = at
    for (let seen = 0; seen < count; seen++) {
      raw = character(content, raw)[1]
    }
  }
  return raw
}

/**
 * A character outside the Char production of XML 1.0.
 * @type {RegExp}
 */
const UNCHARTED = /[^\t\n\r\x20-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/u

/**
 * What the Char production of each XML version keeps out of a document, as
 * itself anywhere in the text and behind a character reference. XML 1.0 keeps
 * both out alike; XML 1.1 admits a reference to every control character but
 * NUL and holds the C0 and C1 controls out as themselves, next line aside
 * (#1524).
 * @type {{[version: string]: {held: RegExp, referenced: RegExp}}}
 */
const CHARTERS = {
  '1.0': {held: UNCHARTED, referenced: UNCHARTED},
  '1.1': {
    held: /[^\t\n\r\x20-\x7E\x85\xA0-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/u,
    referenced: /[\0\uD800-\uDFFF\uFFFE\uFFFF]/u,
  },
}

/**
 * An XML declaration naming version 1.1, which a text opens with or lacks.
 * @type {RegExp}
 */
const ELEVENTH = new RegExp(
  `^<\\?xml${GAP}+version${GAP}*=${GAP}*(["'])1\\.1\\1`,
)

/**
 * The characters a text may not hold under the XML version it declares, 1.0
 * where it declares none.
 * @param {string} text - Source text, its byte order mark held aside
 * @return {{version: string, held: RegExp, referenced: RegExp}} - The version,
 *  and what it keeps out as itself and behind a reference
 */
const chartered = function(text) {
  let version = '1.0'
  if (ELEVENTH.test(text)) {
    version = '1.1'
  }
  return {version: version, ...CHARTERS[version]}
}

/**
 * Whether a numeric reference names a character the charter keeps out, a code
 * point past the highest there is among them.
 * @param {string} name - The text between the `&` and the `;`
 * @param {{referenced: RegExp}} charter - What the document's version keeps out
 * @return {boolean} - True when no document of that version may hold it
 */
const outlawed = function(name, charter) {
  const read = referenced(name)
  return read === undefined || charter.referenced.test(read)
}

/**
 * The code point at an offset as Unicode spells it, `U+` and four hexadecimal
 * digits or more, so a complaint names a character no terminal shows.
 * @param {string} text - Source text
 * @param {number} at - Zero-based offset of the character
 * @return {string} - Its notation, such as `U+0000`
 */
const notated = function(text, at) {
  const code = text.codePointAt(at).toString(16).toUpperCase()
  return `U+${code.padStart(4, '0')}`
}

/**
 * A reference to a parameter entity, capturing its name.
 * @type {RegExp}
 */
const PARAMETERIZED = /%([A-Za-z_][\w.-]*);/g

/**
 * A comment, up to the first close.
 * @type {RegExp}
 */
const ASIDE = /<!--.*?-->/gs

/**
 * A parameter entity declaration, capturing its name and, where it names a
 * file rather than holding its text inline, the system literal in either
 * quote.
 * @type {RegExp}
 */
const BINDING = new RegExp(
  [
    `<!ENTITY${GAP}+%${GAP}+([A-Za-z_][\\w.-]*)${GAP}+(?:`,
    `(?:SYSTEM|PUBLIC${GAP}+(?:"[^"]*"|'[^']*'))${GAP}+(?:"([^"]*)"|'([^']*)')`,
    `|"[^"]*"|'[^']*')`,
  ].join(''), 'g')

/**
 * The first character the charter keeps out that a text holds as itself, or
 * failing that, one the file a parameter entity reference brings in holds,
 * which stands at the reference's `%`. A comment declares and references
 * nothing, and the first declaration of a name binds it (#1524, #1547).
 * @param {string} text - Source text, its byte order mark held aside
 * @param {{version: string, held: RegExp}} charter - What its version keeps out
 * @param {function(string): string} brought - The text of the file a system
 *  literal names, empty where none was read
 * @return {{at: number, what: string, why: string}} - Where it stands and how
 *  a complaint names it, `at` below zero where the text holds none
 */
const contraband = function(text, charter, brought) {
  const held = text.search(charter.held)
  const why = `is one XML ${charter.version} forbids`
  let found = {at: held, what: '', why: why}
  if (held >= 0) {
    found = {at: held, what: `character ${notated(text, held)}`, why: why}
  } else if (text.search(PARAMETERIZED) >= 0) {
    const live = text.replace(ASIDE, (aside) => ' '.repeat(aside.length))
    const bound = new Map([...live.matchAll(BINDING)]
      .map((match) => [match[1], match[2] ?? match[3] ?? '']).reverse())
    const reference = [...live.matchAll(PARAMETERIZED)]
      .map((one) => ({one: one, inside: brought(bound.get(one[1]) ?? '')}))
      .find(({inside}) => inside.search(charter.held) >= 0)
    if (reference) {
      found = {
        at: reference.one.index, what: `parameter entity "${reference.one[1]}"`,
        why: [
          'brings in the character',
          notated(reference.inside, reference.inside.search(charter.held)),
          `that ${why}`,
        ].join(' '),
      }
    }
  }
  return found
}

/**
 * The complaint a forbidden sequence earns, saying where in the source it
 * stands.
 * @param {string} str - XML source
 * @param {number} at - Offset the sequence begins at
 * @param {string} what - How the message should name the sequence
 * @param {string} why - What is wrong with it standing there
 * @return {{reason: string, line: number, pos: number, namespace: boolean}} -
 *  The one-sentence complaint, and where it stands
 */
const complaint = function(str, at, what, why) {
  const {line, pos} = placeAt(str, at)
  return {
    reason: `the ${what} at ${line}:${pos} ${why}`,
    line: line, pos: pos, namespace: false,
  }
}

/**
 * U+FFFD REPLACEMENT CHARACTER, a character XML admits.
 * @type {string}
 */
const REPLACEMENT = '\uFFFD'

/**
 * The bytes UTF-8 writes the replacement character in.
 * @type {Buffer}
 */
const WRITTEN = Buffer.from(REPLACEMENT)

/**
 * The text of a file's bytes, read as UTF-8. A byte UTF-8 cannot read decodes
 * to the replacement character a written one also reads as, so the first such
 * byte reads instead as the lone surrogate U+DC80 to U+DCFF naming it, which
 * no XML document may hold, and the parse refuses the file there (#1547).
 * @param {Buffer} bytes - What the file holds
 * @return {string} - Its text
 */
const textOf = function(bytes) {
  const text = bytes.toString('utf8')
  let read = text
  let last = 0
  let byte = 0
  let at = text.indexOf(REPLACEMENT)
  while (at >= 0) {
    byte += Buffer.byteLength(text.slice(last, at))
    last = at
    at = text.indexOf(REPLACEMENT, at + 1)
    if (!bytes.subarray(byte, byte + WRITTEN.length).equals(WRITTEN)) {
      read = [
        text.slice(0, last),
        String.fromCharCode(0xDC00 + bytes[byte]),
        text.slice(last + 1),
      ].join('')
      at = -1
    }
  }
  return read
}

module.exports = {
  NAMED,
  PARAMETERIZED,
  chartered,
  complaint,
  contraband,
  notated,
  outlawed,
  parted,
  offsetAt,
  placeAt,
  character,
  skip,
  textOf,
}
