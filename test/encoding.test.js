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
 * @param {{declared: string, mark: string, spelled: function(string): Buffer,
 *  sheet: (string|undefined)}} row - The encoding declared, quoted, the byte
 *  order mark, the spelling, and the sheet where it is not the fixture
 * @return {{file: string, text: string, bytes: Buffer}} - The saved file
 */
const saved = function(row) {
  const text = `${row.mark}${(row.sheet ?? CAFE).replace('"UTF-8"', row.declared)}`
  const file = path.join(
    fs.mkdtempSync(path.join(os.tmpdir(), 'xslint-encoding-')), 'cafe.xsl',
  )
  fs.writeFileSync(file, row.spelled(text))
  return {file: file, text: text, bytes: fs.readFileSync(file)}
}

/**
 * Encodings beside UTF-8 and US-ASCII, each with a character that leaves its
 * spelling unreadable and the lone surrogate the read puts in its place: one
 * naming the byte the unreadable sequence opens with, so the parse refuses it
 * where it stands (#1445).
 * @type {Array.<{name: string, declared: string, mark: string,
 *  spelled: function(string): Buffer, flaw: string, surrogate: string}>}
 */
const FLAWED = [
  {
    name: 'Shift_JIS',
    declared: '"Shift_JIS"',
    mark: '',
    spelled: (text) => Buffer.from(text, 'latin1'),
    flaw: '\u0081',
    surrogate: '\uDC81',
  },
  {
    name: 'ISO-8859-3',
    declared: '"ISO-8859-3"',
    mark: '',
    spelled: (text) => Buffer.from(text, 'latin1'),
    flaw: '\u00A5',
    surrogate: '\uDCA5',
  },
  {
    name: 'UTF-16',
    declared: '"UTF-16"',
    mark: '\uFEFF',
    spelled: (text) => Buffer.from(text, 'utf16le'),
    flaw: '\uD800',
    surrogate: '\uDC00',
  },
]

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
    name: 'UTF-16 little-endian without a byte order mark',
    declared: '"UTF-16"',
    mark: '',
    spelled: (text) => Buffer.from(text, 'utf16le'),
  },
  {
    name: 'UTF-16 big-endian without a byte order mark',
    declared: '"UTF-16BE"',
    mark: '',
    spelled: (text) => Buffer.from(text, 'utf16le').swap16(),
  },
  {
    name: 'UTF-8 behind a byte order mark',
    declared: '"UTF-8"',
    mark: '\ufeff',
    spelled: (text) => Buffer.from(text),
  },
]

/**
 * Labels naming an ISO 8859 set `TextDecoder` reads as the windows page
 * holding it, which puts characters on 0x80 to 0x9F where the ISO set keeps
 * the C1 controls, as xsltproc reads them. TIS-620 stays windows-874.
 * @type {Array.<string>}
 */
const ISO = ['ISO-8859-1', 'cp819', 'ISO-8859-9', 'latin5', 'ISO-8859-11']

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
      const {file, text} = saved(row)
      assert.ok(holds(file, text), `cannot hold ${row.name}`)
    })
  })
  it('cannot hold a character EUC-JP spells in two bytes', function() {
    const {file} = saved({
      declared: '"EUC-JP"', mark: '', spelled: (text) => Buffer.from(text),
    })
    assert.ok(
      !holds(file, decoded(file)),
      'holds a two-byte EUC-JP character it cannot write back',
    )
  })
  ISO.forEach((label) => {
    it(`should read byte 0x80 of a ${label} stylesheet as U+0080`, function() {
      const {file, text} = saved({
        declared: `"${label}"`,
        mark: '',
        spelled: (sheet) => Buffer.from(sheet, 'latin1'),
        sheet: CAFE.replace('é', '\u0080'),
      })
      assert.equal(decoded(file), text, `reads byte 0x80 of ${label} as more`)
    })
    it(`cannot hold a euro sign in a ${label} stylesheet`, function() {
      assert.ok(
        !holds(
          saved({
            declared: `"${label}"`,
            mark: '',
            spelled: (sheet) => Buffer.from(sheet, 'latin1'),
            sheet: CAFE.replace('é', 'e'),
          }).file,
          CAFE.replace('"UTF-8"', `"${label}"`).replace('é', '€'),
        ),
        `holds a euro sign ${label} has no byte for`,
      )
    })
  })
  it('should read byte 0x80 of a TIS-620 stylesheet as a euro sign', function() {
    const {file, text} = saved({
      declared: '"TIS-620"',
      mark: '',
      spelled: (sheet) => Buffer.from(sheet, 'latin1'),
      sheet: CAFE.replace('é', '\u0080'),
    })
    assert.equal(
      decoded(file), text.replace('\u0080', '€'), 'reads byte 0x80 as U+0080',
    )
  })
  it('should read a byte past 0x7F of a US-ASCII stylesheet as none', function() {
    const {file, text} = saved({
      declared: '"US-ASCII"',
      mark: '',
      spelled: (sheet) => Buffer.from(sheet, 'latin1'),
    })
    assert.equal(
      decoded(file), text.replace('é', '\uDCE9'), 'reads a byte ASCII lacks',
    )
  })
  it('cannot hold a character past 0x7F in a US-ASCII stylesheet', function() {
    assert.ok(
      !holds(
        saved({
          declared: '"US-ASCII"',
          mark: '',
          spelled: (sheet) => Buffer.from(sheet, 'latin1'),
          sheet: CAFE.replace('é', 'e'),
        }).file,
        CAFE.replace('"UTF-8"', '"US-ASCII"'),
      ),
      'holds a character ASCII has no byte for',
    )
  })
  FLAWED.forEach((row) => {
    it(`should read a byte ${row.name} cannot read as a lone surrogate`, function() {
      const {file, text} = saved({
        declared: row.declared,
        mark: row.mark,
        spelled: row.spelled,
        sheet: CAFE.replace('é', row.flaw),
      })
      assert.equal(
        decoded(file), text.replace(row.flaw, row.surrogate),
        `reads a byte ${row.name} cannot read as a character the parse accepts`,
      )
    })
  })
  it('cannot hold a replacement character in a Shift_JIS stylesheet', function() {
    assert.ok(
      !holds(
        saved({
          declared: '"Shift_JIS"',
          mark: '',
          spelled: (sheet) => Buffer.from(sheet, 'latin1'),
          sheet: CAFE.replace('é', 'e'),
        }).file,
        CAFE.replace('"UTF-8"', '"Shift_JIS"').replace('é', '\uFFFD'),
      ),
      'holds a replacement character Shift_JIS spells as a lone lead byte',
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
