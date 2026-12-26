/*
 * SPDX-FileCopyrightText: Copyright (c) 2025-2026 Max Trunnikov
 * SPDX-License-Identifier: MIT
 */

/*
 * The text of a file read in the encoding it is in, and written back in it,
 * as XML 1.0 Appendix F finds that encoding: its byte order mark first, then
 * the encoding its declaration names, then UTF-8 (#1445).
 */

const fs = require('fs')
const {GAP} = require('./tokens')
const {logger} = require('./logger')
const {textOf} = require('./source')

/**
 * An XML declaration, or the text declaration of an external entity, naming
 * an encoding, capturing the name inside either quote.
 * @type {RegExp}
 */
const DECLARED = new RegExp(
  [
    `^<\\?xml(?:${GAP}+version${GAP}*=${GAP}*(?:"[^"]*"|'[^']*'))?`,
    `${GAP}+encoding${GAP}*=${GAP}*(?:"([^"]*)"|'([^']*)')`,
  ].join(''))

/**
 * The bytes XML 1.0 Appendix F reads an encoding off before any declaration:
 * a byte order mark, or the `<?` a UTF-16 file without one opens with.
 * @type {Array.<[string, Array.<number>]>}
 */
const OPENINGS = [
  ['utf-8', [0xEF, 0xBB, 0xBF]],
  ['utf-16be', [0xFE, 0xFF]],
  ['utf-16le', [0xFF, 0xFE]],
  ['utf-16be', [0x00, 0x3C, 0x00, 0x3F]],
  ['utf-16le', [0x3C, 0x00, 0x3F, 0x00]],
]

/**
 * The name of the encoding the bytes of a file are in, off its opening bytes
 * first and its declaration after, and UTF-8 where neither names one.
 * @param {Buffer} bytes - What the file holds
 * @return {string} - The name, as the file spells it
 */
const labelOf = function(bytes) {
  const opening = OPENINGS.find(
    ([, opened]) => opened.every((byte, index) => bytes[index] === byte),
  )
  const declared = bytes.subarray(0, bytes.indexOf('?>') + 2)
    .toString('latin1').match(DECLARED)
  let label = 'utf-8'
  if (opening) {
    label = opening[0]
  } else if (declared) {
    label = declared[1] ?? declared[2]
  }
  return label
}

/**
 * The encodings read without a `TextDecoder`: UTF-8, through `textOf`, which
 * reads a byte UTF-8 cannot as a character no document may hold (#1547).
 * @type {{[name: string]: function(Buffer): string}}
 */
const READINGS = {'utf-8': textOf}

/**
 * The encodings a `Buffer` writes itself, each with how it spells a text.
 * @type {{[name: string]: function(string): Buffer}}
 */
const SPELLINGS = {
  'utf-8': (text) => Buffer.from(text),
  'utf-16le': (text) => Buffer.from(text, 'utf16le'),
  'utf-16be': (text) => Buffer.from(text, 'utf16le').swap16(),
}

/**
 * The character each byte of a one-byte encoding decodes to alone.
 * @param {TextDecoder} decoder - The decoder of the encoding
 * @return {Array.<string>} - The characters, by byte
 */
const charactersOf = function(decoder) {
  return [...Array(256).keys()].map(
    (byte) => decoder.decode(Uint8Array.of(byte)),
  )
}

/**
 * The spelling of any other encoding, one byte a character. A character the
 * encoding spells in two bytes, or cannot spell, comes out wrong, and `holds`
 * catches it.
 * @param {Array.<string>} characters - The character of each byte
 * @return {function(string): Buffer} - The spelling
 */
const bytewise = function(characters) {
  const table = new Map(characters.map((character, byte) => [character, byte]))
  return (text) => Buffer.from(
    [...text].map((character) => table.get(character)),
  )
}

/**
 * The C1 controls, which an ISO 8859 set puts on bytes 0x80 to 0x9F.
 * @type {Array.<string>}
 */
const CONTROLS = [...Array(32).keys()].map(
  (index) => String.fromCharCode(0x80 + index),
)

/**
 * A label naming an ISO 8859 set. `TextDecoder` reads ISO-8859-1, -9 and -11
 * as the windows page holding each, which puts other characters where the
 * set keeps its controls. TIS-620 stays windows-874, as xsltproc reads it.
 * @type {RegExp}
 */
const ISO = /^(?:iso|l[0-9]|latin|csisolatin|cp819|ibm819)/

/**
 * An ISO 8859 set read off the windows page holding it: the page from 0xA0
 * up, and the C1 controls below.
 * @param {TextDecoder} decoder - The decoder of the windows page
 * @return {{text: function(Buffer): string, bytes: function(string): Buffer}}
 *  - How the set reads bytes and spells a text
 */
const restored = function(decoder) {
  const page = charactersOf(decoder)
  const characters = page.slice(0, 0x80).concat(CONTROLS, page.slice(0xA0))
  return {
    text: (bytes) => Array.from(bytes, (byte) => characters[byte]).join(''),
    bytes: bytewise(characters),
  }
}

/**
 * US-ASCII, which has no character past 0x7F, so such a byte reads as the
 * lone surrogate U+DC80 to U+DCFF naming it, which the parse refuses where it
 * stands, as `textOf` reads one UTF-8 cannot. `TextDecoder` reads its labels
 * as windows-1252.
 * @type {{text: function(Buffer): string, bytes: function(string): Buffer}}
 */
const ASCII = {
  text: (bytes) => bytes.toString('latin1').replace(
    /[\u0080-\u00FF]/g,
    (character) => String.fromCharCode(0xDC00 + character.charCodeAt(0)),
  ),
  bytes: (text) => Buffer.from(text, 'latin1'),
}

/**
 * The labels naming US-ASCII, each to its encoding.
 * @type {Map.<string, object>}
 */
const NAMED = new Map(
  ['us-ascii', 'ascii', 'ansi_x3.4-1968'].map((label) => [label, ASCII]),
)

/**
 * The text of bytes a strict read refused, read leniently, with the first
 * character it could not read as the lone surrogate U+DC00 to U+DCFF naming
 * the byte that sequence opens with, which the parse refuses where it stands,
 * as `textOf` marks a byte UTF-8 cannot read.
 * @param {string} label - The name of the encoding
 * @param {Buffer} bytes - What the file holds
 * @return {string} - Its text
 */
const marked = function(label, bytes) {
  const decoder = new TextDecoder(label, {ignoreBOM: true, fatal: true})
  const whole = new TextDecoder(label, {ignoreBOM: true}).decode(bytes)
  let read = ''
  let opening = 0
  let flaw = -1
  for (let index = 0; index <= bytes.length && flaw < 0; index++) {
    try {
      const piece = decoder.decode(
        bytes.subarray(index, index + 1), {stream: index < bytes.length},
      )
      read = `${read}${piece}`
      if (piece.length > 0) {
        opening = index + 1
      }
    } catch {
      flaw = opening
    }
  }
  return [
    whole.slice(0, read.length),
    String.fromCharCode(0xDC00 + bytes[flaw]),
    whole.slice(read.length + 1),
  ].join('')
}

/**
 * The text a `TextDecoder` reads off bytes, marking a byte its encoding cannot
 * read, which a lenient read would turn into a replacement character the parse
 * accepts.
 * @param {string} label - The name of the encoding
 * @return {function(Buffer): string} - The read
 */
const strict = function(label) {
  const decoder = new TextDecoder(label, {ignoreBOM: true, fatal: true})
  return (bytes) => {
    let text
    try {
      text = decoder.decode(bytes)
    } catch {
      text = marked(label, bytes)
    }
    return text
  }
}

/**
 * The encoding a `TextDecoder` knows by a label. It keeps a byte order mark
 * as the character it decodes to, so the text writes back whole.
 * @param {string} file - Path of the file
 * @param {string} label - The name of the encoding
 * @return {{text: function(Buffer): string, bytes: function(string): Buffer}}
 *  - How the encoding reads bytes and spells a text
 */
const decoding = function(file, label) {
  let decoder
  try {
    decoder = new TextDecoder(label, {ignoreBOM: true})
  } catch {
    throw Object.assign(
      new Error(
        `File ${file} declares the encoding ${label}, which xslint cannot decode`,
      ),
      {reason: `its encoding ${label} being one xslint cannot decode`},
    )
  }
  let encoding
  if (
    decoder.encoding.startsWith('windows-') &&
    ISO.test(label.trim().toLowerCase())
  ) {
    encoding = restored(decoder)
  } else {
    encoding = {
      text: READINGS[decoder.encoding] ?? strict(label),
      bytes: SPELLINGS[decoder.encoding] ?? bytewise(charactersOf(decoder)),
    }
  }
  return encoding
}

/**
 * The encoding the bytes of a file are in.
 * @param {string} file - Path of the file
 * @param {Buffer} bytes - What the file holds
 * @return {{text: function(Buffer): string, bytes: function(string): Buffer}}
 *  - How the encoding reads bytes and spells a text
 */
const encodingOf = function(file, bytes) {
  const label = labelOf(bytes)
  return NAMED.get(label.trim().toLowerCase()) ?? decoding(file, label)
}

/**
 * The text of a file, in the encoding it is in.
 * @param {string} file - Path of the file
 * @param {Buffer} bytes - What the file holds, read from it by default
 * @return {string} - Its text
 */
const decoded = function(file, bytes = fs.readFileSync(file)) {
  return encodingOf(file, bytes).text(bytes)
}

/**
 * What a file holds, or nothing with a warning where its read throws: a file
 * whose mode shuts the run out, or one in an encoding no decoder knows.
 * @param {string} file - Path of the file
 * @return {Array.<string>} - Its content, or no entry where it was not read
 */
const contentsOf = function(file) {
  let contents = []
  try {
    contents = [decoded(file)]
  } catch (error) {
    logger.warn(`File ${file} was not read, ${error.reason ?? `the system refusing it with ${error.code}`}`)
  }
  return contents
}

/**
 * The bytes a text takes in the encoding a file is in, so a fix is written
 * back in it and never as UTF-8 under a declaration naming another.
 * @param {string} file - Path of the file
 * @param {string} text - The text to write into it
 * @return {Buffer} - The bytes of the text
 */
const encoded = function(file, text) {
  return encodingOf(file, fs.readFileSync(file)).bytes(text)
}

/**
 * Whether the encoding a file is in can spell a text, so that the bytes read
 * as the same text again.
 * @param {string} file - Path of the file
 * @param {string} text - The text
 * @return {boolean} - Whether it can
 */
const holds = function(file, text) {
  return decoded(file, encoded(file, text)) === text
}

module.exports = {contentsOf, decoded, encoded, holds}
