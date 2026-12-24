/*
 * SPDX-FileCopyrightText: Copyright (c) 2025-2026 Max Trunnikov
 * SPDX-License-Identifier: MIT
 */

const {decoded, encoded, holds} = require('../src/encoding')
const assert = require('assert')
const fs = require('fs')
const os = require('os')
const path = require('path')

/**
 * The committed stylesheet every row saves in an encoding of its own, its
 * declaration naming UTF-8 and its text holding a character past ASCII.
 * @type {string}
 */
const CAFE = fs.readFileSync(
  path.resolve(__dirname, 'resources', 'encoding', 'cafe.xsl'), 'utf-8',
)

/**
 * The fixture saved under the encoding a row declares, through the bytes the
 * row spells the text in, and the text a decoder reads back out of them.
 * @param {{declared: string, mark: string, spelled: function(string): Buffer}}
 *  row - The encoding declared, quoted, the byte order mark, and the spelling
 * @return {{file: string, text: string, bytes: Buffer}} - The saved file
 */
const saved = function(row) {
  const text = `${row.mark}${CAFE.replace('"UTF-8"', row.declared)}`
  const file = path.join(
    fs.mkdtempSync(path.join(os.tmpdir(), 'xslint-encoding-')), 'cafe.xsl',
  )
  fs.writeFileSync(file, row.spelled(text))
  return {file: file, text: text, bytes: fs.readFileSync(file)}
}

/**
 * Encodings a processor reads a stylesheet in, each with the byte order mark
 * it opens with and the bytes it spells a text in. A UTF-16 file names its
 * byte order in the mark alone, so each order takes a row, and a declaration
 * quotes its encoding either way (#1445).
 * @type {Array.<{name: string, declared: string, mark: string,
 *  spelled: function(string): Buffer}>}
 */
const SAVED = [
  {
    name: 'ISO-8859-1',
    declared: '"ISO-8859-1"',
    mark: '',
    spelled: (text) => Buffer.from(text, 'latin1'),
  },
  {
    name: 'ISO-8859-1 declared in single quotes',
    declared: '\'ISO-8859-1\'',
    mark: '',
    spelled: (text) => Buffer.from(text, 'latin1'),
  },
  {
    name: 'UTF-16 big-endian',
    declared: '"UTF-16"',
    mark: '\ufeff',
    spelled: (text) => Buffer.from(text, 'utf16le').swap16(),
  },
  {
    name: 'UTF-16 little-endian',
    declared: '"UTF-16"',
    mark: '\ufeff',
    spelled: (text) => Buffer.from(text, 'utf16le'),
  },
  {
    name: 'UTF-8 behind a byte order mark',
    declared: '"UTF-8"',
    mark: '\ufeff',
    spelled: (text) => Buffer.from(text),
  },
]

describe('encoding', function() {
  SAVED.forEach((row) => {
    it(`should read a stylesheet saved in ${row.name}`, function() {
      const {file, text} = saved(row)
      assert.equal(decoded(file), text, `cannot read ${row.name}`)
    })
    it(`should write a stylesheet back in ${row.name}`, function() {
      const {file, bytes} = saved(row)
      assert.deepEqual(
        encoded(file, decoded(file)), bytes, `cannot write ${row.name} back`,
      )
    })
    it(`should hold the text of a stylesheet saved in ${row.name}`, function() {
      assert.ok(holds(saved(row).file), `cannot hold ${row.name}`)
    })
  })
  it('cannot hold a character EUC-JP spells in two bytes', function() {
    assert.ok(
      !holds(saved({
        declared: '"EUC-JP"', mark: '', spelled: (text) => Buffer.from(text),
      }).file),
      'holds a two-byte EUC-JP character it cannot write back',
    )
  })
  it('names the encoding it cannot decode', function() {
    assert.throws(
      () => decoded(saved({
        declared: '"UTF-32"', mark: '', spelled: (text) => Buffer.from(text),
      }).file),
      /declares the encoding UTF-32/,
    )
  })
})
