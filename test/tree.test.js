/*
 * SPDX-FileCopyrightText: Copyright (c) 2025-2026 Max Trunnikov
 * SPDX-License-Identifier: MIT
 */

const {EVERY, named, runOf} = require('../src/tree')
const {xml} = require('../src/helpers')
const path = require('path')
const fs = require('fs')
const assert = require('assert')

/**
 * The XSLT namespace, the one a prefixed wildcard names on the axis today.
 * @type {string}
 */
const XSLT = 'http://www.w3.org/1999/XSL/Transform'

/**
 * The stylesheet these cases walk. It is the one fixture holding elements of
 * three namespaces at once — XSLT's, `urn:my` and none — which is what a
 * bucket standing under a namespace alone has to tell apart.
 * @type {Document}
 */
const SHEET = xml.parsedFromString(
  fs.readFileSync(
    path.resolve(__dirname, 'resources', 'selectors', 'candidates.xsl'),
    'utf-8',
  ),
)

/**
 * Variables of that stylesheet, each with which of its child nodes to start
 * from, the text that node stands in once a processor has stripped the
 * comments and merged what they parted, and the offsets into it of the line
 * feeds a character reference spells: a CDATA section is text spelled another
 * way, an element ends the run, and a node partway in reads the whole of it.
 * @type {Array.<[string, number, string, Array.<number>]>}
 */
const RUNS = [
  ['fifteen', 0, 'gamma', []],
  ['sixteen', 0, 'delta', []],
  ['twenty-two', 0, 'iota\n  ', []],
  ['twenty-two', 2, 'iota\n  ', []],
  ['twenty-three', 0, 'lambdanu\n  ', []],
  ['twenty-three', 1, 'lambdanu\n  ', []],
  ['twenty-four', 0, 'mu\r', []],
  ['twenty-five', 0, '\nxi\npi\n\n  ', [0, 3, 6]],
  ['twenty-five', 2, '\nxi\npi\n\n  ', [0, 3, 6]],
  ['twenty-six', 0, 'rho&\u{1F600}\n', [6]],
]

describe('tree', function() {
  it('buckets a namespace under the key a split reads back', function() {
    assert.deepStrictEqual(
      (named(SHEET).buckets.get(`${XSLT} ${EVERY}`) ?? []).map(
        (one) => one.localName,
      ),
      Array.from(SHEET.getElementsByTagNameNS(XSLT, '*')).map(
        (one) => one.localName,
      ),
      [
        'the walk writes the every-element bucket of a namespace under a key',
        'EVERY does not spell, so the two have to agree by hand and the',
        'wildcard a split reads back finds nothing (#893)',
      ].join(' '),
    )
  })
  RUNS.forEach(([name, index, text, spelled]) => {
    it(`reads the run of text child ${index} of ${name} stands in`, function() {
      assert.deepStrictEqual(
        runOf(
          Array.from(SHEET.getElementsByTagNameNS(XSLT, 'variable'))
            .find((one) => one.getAttribute('name') === name)
            .childNodes.item(index),
        ),
        {text: text, spelled: spelled},
        `cannot read the text ${name} holds as the processor merges it`,
      )
    })
  })
})
