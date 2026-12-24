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
 * The byte order marks, each with the encoding it opens a file in.
 * @type {Array.<[string, Array.<number>]>}
 */
const MARKS = [
  ['utf-8', [0xEF, 0xBB, 0xBF]],
  ['utf-16be', [0xFE, 0xFF]],
  ['utf-16le', [0xFF, 0xFE]],
]

/**
 * The decoder for the encoding the bytes of a file are in. It keeps a byte
 * order mark as the character it decodes to, so the text writes back whole.
 * @param {string} file - Path of the file
 * @param {Buffer} bytes - What the file holds
 * @return {TextDecoder} - The decoder
 */
const decoderOf = function(file, bytes) {
  const mark = MARKS.find(
    ([, opening]) => opening.every((byte, index) => bytes[index] === byte),
  )
  const declared = bytes.subarray(0, bytes.indexOf('?>') + 2)
    .toString('latin1').match(DECLARED)
  let label = 'utf-8'
  if (mark) {
    label = mark[0]
  } else if (declared) {
    label = declared[1] ?? declared[2]
  }
  let decoder
  try {
    decoder = new TextDecoder(label, {ignoreBOM: true})
  } catch {
    throw new Error(
      `File ${file} declares the encoding ${label}, which xslint cannot decode`,
    )
  }
  return decoder
}

/**
 * The text of a file, in the encoding it is in.
 * @param {string} file - Path of the file
 * @param {Buffer} bytes - What the file holds, read from it by default
 * @return {string} - Its text
 */
const decoded = function(file, bytes = fs.readFileSync(file)) {
  return decoderOf(file, bytes).decode(bytes)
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
 * The bytes a text takes in the encoding a file is in, so a fix is written
 * back in it and never as UTF-8 under a declaration naming another.
 * @param {string} file - Path of the file
 * @param {string} text - The text to write into it
 * @return {Buffer} - The bytes of the text
 */
const encoded = function(file, text) {
  const decoder = decoderOf(file, fs.readFileSync(file))
  return (SPELLINGS[decoder.encoding] ?? bytewise(decoder))(text)
}

/**
 * Whether the encoding a file is in can write its text back, so that the
 * bytes read as the same text again.
 * @param {string} file - Path of the file
 * @return {boolean} - Whether it can
 */
const holds = function(file) {
  const text = decoded(file)
  return decoded(file, encoded(file, text)) === text
}

module.exports = {decoded, encoded, holds}
