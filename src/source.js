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
 * The value an attribute literal parses to, each reference read as the
 * character it stands for, or nothing where one names an entity no walk of
 * the raw text can place.
 * @param {string} literal - The value between the quotes, as written
 * @return {Array.<string>} - The value it parses to, or nothing
 */
const parsedOf = function(literal) {
  const read = []
  let at = 0
  while (at < literal.length) {
    const [char, next] = character(literal, at)
    read.push(char)
    at = next
  }
  let parsed = [read.join('')]
  if (read.includes(undefined)) {
    parsed = []
  }
  return parsed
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

module.exports = {
  NAMED,
  chartered,
  notated,
  outlawed,
  parted,
  offsetAt,
  placeAt,
  character,
  parsedOf,
  skip,
}
