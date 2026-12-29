/*
 * SPDX-FileCopyrightText: Copyright (c) 2025-2026 Max Trunnikov
 * SPDX-License-Identifier: MIT
 */

const {deletion, escaped, excision, substitution} = require('../src/fixes')
const {xml} = require('../src/helpers')
const {walked} = require('../src/tree')
const path = require('path')
const fs = require('fs')
const assert = require('assert')

/**
 * The stylesheet these cases read an attribute out of. It is the one fixture
 * holding a value in each delimiter, which is what the cases need: the
 * delimiter decides which quote has to be written as a reference, and
 * {@link substitution} reads it from the source rather than assuming one.
 * @type {string}
 */
const CONTENT = fs.readFileSync(
  path.resolve(
    __dirname, 'resources', 'fix', 'entity-in-a-rewritten-value.xsl',
  ),
  'utf-8',
)

/**
 * A stylesheet whose internal subset declares the entities an `href` and a
 * `disable-output-escaping` are spelled through, so a span read off the source
 * for either crosses a reference no walk of the raw text can place (#1556).
 * @type {string}
 */
const DECLARED = fs.readFileSync(
  path.resolve(
    __dirname, 'resources', 'fix', 'a-declared-entity-in-a-cut-span.xsl',
  ),
  'utf-8',
)

/**
 * Every `select` the fixture carries, in document order.
 * @type {Array.<Node>}
 */
const SELECTS = walked(xml.parsedFromString(CONTENT)).filter(
  (node) => node.nodeType === 2 && node.nodeName === 'select',
)

/**
 * Which of them stands in which delimiter, so a case names the quote it is
 * about rather than an index nobody can read.
 * @type {{[quote: string]: number}}
 */
const QUOTED = {'"': 0, '\'': 2}

/**
 * What a value holding a character XML forbids inside an attribute must be
 * written as, one row per character and per delimiter. Both `>` and `]]>`
 * stay untouched in `delimited` (#718, #1427). The ampersand
 * goes first so escaping the delimiter never turns `&quot;` into `&amp;quot;`.
 * @type {Array.<{name: string, quote: string, value: string, spelt: string}>}
 */
const CASES = [
  {
    name: 'writes an ampersand a value holds as a reference',
    quote: '"', value: 'alpha & beta', spelt: 'alpha &amp; beta',
  },
  {
    name: 'writes a less-than a value holds as a reference',
    quote: '"', value: '@x < 1', spelt: '@x &lt; 1',
  },
  {
    name: 'leaves a greater-than a value holds as it stands',
    quote: '"', value: '@x > 1', spelt: '@x > 1',
  },
  {
    name: 'writes the double quote a double-quoted value stands in',
    quote: '"', value: '@x = "gamma"', spelt: '@x = &quot;gamma&quot;',
  },
  {
    name: 'leaves a single quote inside a double-quoted value alone',
    quote: '"', value: '@x = \'gamma\'', spelt: '@x = \'gamma\'',
  },
  {
    name: 'writes the single quote a single-quoted value stands in',
    quote: '\'', value: '@x = \'delta\'', spelt: '@x = &apos;delta&apos;',
  },
  {
    name: 'leaves a double quote inside a single-quoted value alone',
    quote: '\'', value: '@x = "delta"', spelt: '@x = "delta"',
  },
  {
    name: 'writes an ampersand once where the delimiter needs one too',
    quote: '"', value: 'a & "b"', spelt: 'a &amp; &quot;b&quot;',
  },
  {
    name: 'leaves a CDATA close sequence inside an attribute value alone',
    quote: '"', value: 'a ]]> b', spelt: 'a ]]> b',
  },
]

/**
 * What character data must be written as when a fix spells it into an element
 * body: `&` and `<`, the `>` of `]]>`, and `\r` as `&#13;` (#982, #1427).
 * @type {Array.<{name: string, value: string, spelt: string}>}
 */
const CHARACTER = [
  {
    name: 'writes an ampersand in character data as a reference',
    value: 'alpha & beta', spelt: 'alpha &amp; beta',
  },
  {
    name: 'writes a less-than in character data as a reference',
    value: 'a < b', spelt: 'a &lt; b',
  },
  {
    name: 'leaves a lone greater-than in character data alone',
    value: 'a > b', spelt: 'a > b',
  },
  {
    name: 'leaves a single bracket before greater-than in character data alone',
    value: 'a ]> b', spelt: 'a ]> b',
  },
  {
    name: 'writes the greater-than of a CDATA close sequence as a reference',
    value: 'a ]]> b', spelt: 'a ]]&gt; b',
  },
  {
    name: 'writes a carriage return in character data as a numeric reference',
    value: 'a \r b', spelt: 'a &#13; b',
  },
  {
    name: 'writes an ampersand once where character data also holds ]]> and CR',
    value: 'a & b < c ]]> d \r e',
    spelt: 'a &amp; b &lt; c ]]&gt; d &#13; e',
  },
]

describe('fixes', function() {
  CASES.forEach((row) => {
    it(row.name, function() {
      assert.equal(
        substitution(
          SELECTS[QUOTED[row.quote]], row.value, CONTENT,
        ).replacement,
        row.spelt,
        [
          'a value written back into an attribute cannot spell a character',
          'XML forbids there as itself',
        ].join(' '),
      )
    })
  })
  CHARACTER.forEach((row) => {
    it(row.name, function() {
      assert.equal(
        escaped(row.value),
        row.spelt,
        [
          'character data written by a fix cannot spell a character XML',
          'forbids or a parser normalizes as itself',
        ].join(' '),
      )
    })
  })
  it('withholds the cut of an element spelled through a declared entity', function() {
    assert.equal(
      excision(
        xml.parsedFromString(DECLARED).getElementsByTagName('xsl:include')[0],
        DECLARED,
      ),
      undefined,
      'a cut across a reference nobody can place cannot be offered as a fix',
    )
  })
  it('withholds the deletion of an attribute spelled through a declared entity', function() {
    assert.equal(
      deletion(
        xml.parsedFromString(DECLARED).getElementsByTagName('xsl:text')[0]
          .getAttributeNode('disable-output-escaping'),
        DECLARED,
      ),
      undefined,
      'a deletion across a reference nobody can place cannot be offered as a fix',
    )
  })
})
