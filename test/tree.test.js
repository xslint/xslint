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
 * Variables of that stylesheet, each beside the text its first text node
 * stands in once a processor has stripped the comments and merged what they
 * parted: a CDATA section is text spelled another way, and an element ends
 * the run.
 * @type {Array.<[string, string]>}
 */
const RUNS = [
  ['fifteen', 'gamma'],
  ['sixteen', 'delta'],
  ['twenty-two', 'iota\n  '],
  ['twenty-three', 'lambdanu\n  '],
  ['twenty-four', 'mu\r'],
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
  RUNS.forEach(([name, run]) => {
    it(`reads the run of text the first text node of ${name} stands in`, function() {
      assert.equal(
        runOf(
          Array.from(SHEET.getElementsByTagNameNS(XSLT, 'variable'))
            .find((one) => one.getAttribute('name') === name)
            .childNodes.item(0),
        ),
        run,
        `cannot read the text ${name} holds as the processor merges it`,
      )
    })
  })
})
