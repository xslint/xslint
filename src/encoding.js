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
 * The encodings a `Buffer` writes itself, each with how it spells a text.
 * @type {{[name: string]: function(string): Buffer}}
 */
const SPELLINGS = {
  'utf-8': (text) => Buffer.from(text),
  'utf-16le': (text) => Buffer.from(text, 'utf16le'),
  'utf-16be': (text) => Buffer.from(text, 'utf16le').swap16(),
}

/**
 * The spelling of any other encoding, one byte a character, read off what
 * each byte decodes to alone. A character the encoding spells in two bytes,
 * or cannot spell, comes out wrong, and `holds` catches it.
 * @param {TextDecoder} decoder - The decoder of the encoding
 * @return {function(string): Buffer} - The spelling
 */
const bytewise = function(decoder) {
  const table = new Map([...Array(256).keys()].map(
    (byte) => [decoder.decode(Uint8Array.of(byte)), byte],
  ))
  return (text) => Buffer.from(
    [...text].map((character) => table.get(character)),
  )
}

/**
 * ISO-8859-1, which reads byte N as U+00N. `TextDecoder` reads its labels as
 * windows-1252, which puts other characters on 0x80 to 0x9F.
 * @type {{text: function(Buffer): string, bytes: function(string): Buffer}}
 */
const LATIN = {
  text: (bytes) => bytes.toString('latin1'),
  bytes: (text) => Buffer.from(text, 'latin1'),
}

/**
 * US-ASCII, which has no character past 0x7F, so such a byte reads as the
 * replacement character the parser refuses. `TextDecoder` reads its labels
 * as windows-1252 too.
 * @type {{text: function(Buffer): string, bytes: function(string): Buffer}}
 */
const ASCII = {
  text: (bytes) => LATIN.text(bytes).replace(/[\u0080-\u00FF]/g, '\ufffd'),
  bytes: LATIN.bytes,
}

/**
 * The labels of the encodings `TextDecoder` reads otherwise than XML does.
 * @type {Map.<string, object>}
 */
const NAMED = new Map(
  [
    'iso-8859-1', 'iso8859-1', 'iso88591', 'iso_8859-1', 'iso_8859-1:1987',
    'iso-ir-100', 'latin1', 'l1', 'cp819', 'ibm819', 'csisolatin1',
  ].map((label) => [label, LATIN]).concat(
    ['us-ascii', 'ascii', 'ansi_x3.4-1968'].map((label) => [label, ASCII]),
  ),
)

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
    throw new Error(
      `File ${file} declares the encoding ${label}, which xslint cannot decode`,
    )
  }
  return {
    text: (bytes) => decoder.decode(bytes),
    bytes: SPELLINGS[decoder.encoding] ?? bytewise(decoder),
  }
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

module.exports = {decoded, encoded, holds}
