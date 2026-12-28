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
 * Variables of a fixture, each with a child node to start from, the text it
 * stands in once a processor strips the comments and merges what they parted,
 * and the line feeds a character reference spells there: a CDATA section is
 * text spelled another way, an element ends the run, and a node partway in
 * reads the whole of it (#1551).
 * @type {Array.<[Array.<string>, string, number, string, Array.<number>]>}
 */
const RUNS = [
  [['selectors', 'candidates.xsl'], 'fifteen', 0, 'gamma', []],
  [['selectors', 'candidates.xsl'], 'sixteen', 0, 'delta', []],
  [['selectors', 'candidates.xsl'], 'twenty-two', 0, 'iota\n  ', []],
  [['selectors', 'candidates.xsl'], 'twenty-two', 2, 'iota\n  ', []],
  [['selectors', 'candidates.xsl'], 'twenty-three', 0, 'lambdanu\n  ', []],
  [['selectors', 'candidates.xsl'], 'twenty-three', 1, 'lambdanu\n  ', []],
  [['selectors', 'candidates.xsl'], 'twenty-four', 0, 'mu\r', []],
  [
    ['entities', 'line-feeds-spelled-in-a-text.xsl'], 'one', 0,
    '\nxi\npi\n\n  ', [0, 3, 6],
  ],
  [
    ['entities', 'line-feeds-spelled-in-a-text.xsl'], 'one', 2,
    '\nxi\npi\n\n  ', [0, 3, 6],
  ],
  [
    ['entities', 'line-feeds-spelled-in-a-text.xsl'], 'two', 0,
    'rho&\u{1F600}\n', [6],
  ],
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
  RUNS.forEach(([fixture, name, index, text, spelled]) => {
    it(`reads the run of text child ${index} of ${name} in ${fixture.join('/')} stands in`, function() {
      assert.deepStrictEqual(
        runOf(
          Array.from(
            xml.parsedFromString(
              fs.readFileSync(
                path.resolve(__dirname, 'resources', ...fixture), 'utf-8',
              ),
            ).getElementsByTagNameNS(XSLT, 'variable'),
          )
            .find((one) => one.getAttribute('name') === name)
            .childNodes.item(index),
        ),
        {text: text, spelled: spelled},
        `cannot read the text ${name} holds as the processor merges it`,
      )
    })
  })
})
