/*
 * SPDX-FileCopyrightText: Copyright (c) 2025-2026 Max Trunnikov
 * SPDX-License-Identifier: MIT
 */

const {enclosed, nameOf} = require('../src/expressions')
const {xml, yaml} = require('../src/helpers')
const {nodes} = require('../src/xpath')
const path = require('path')
const assert = require('assert')

/**
 * Attribute values paired with the expressions their braces enclose, each
 * expected as `[offset, expression]`.
 * @type {Array.<{name: string, value: string,
 *  found: Array.<[number, string]>}>}
 */
const TEMPLATES = [
  {
    name: 'encloses a whole value written as one expression',
    value: '{count(item) = 0}',
    found: [[1, 'count(item) = 0']],
  },
  {
    name: 'encloses three expressions among literal text',
    value: 'a{$x}b{$y}c{$z}',
    found: [[2, '$x'], [7, '$y'], [12, '$z']],
  },
  {
    name: 'keeps a brace inside a string literal out of an expression',
    value: 'x{concat("}", $y)}z',
    found: [[2, 'concat("}", $y)']],
  },
  {
    name: 'keeps an astral character in a literal from shifting the closing brace',
    value: '{concat(\'\u{1F600}\', @name)}',
    found: [[1, 'concat(\'\u{1F600}\', @name)']],
  },
  {
    name: 'balances the braces a map constructor opens',
    value: '{map{"a": 1}("a")}',
    found: [[1, 'map{"a": 1}("a")']],
  },
  {
    name: 'reads a doubled brace as an escaped one',
    value: '{{count(item) = 0}}',
    found: [],
  },
  {
    name: 'encloses an expression standing after an escaped brace',
    value: '{{literal}} {$x}',
    found: [[13, '$x']],
  },
  {
    name: 'carries a brace that never closes with the rest of the value',
    value: 'a{count(item) = 0',
    found: [[1, '{count(item) = 0']],
  },
  {
    name: 'carries a brace whose closing one stands inside a literal',
    value: 'b{concat("}", $y)',
    found: [[1, '{concat("}", $y)']],
  },
  {
    name: 'carries a lone closing brace standing in the text',
    value: 'c}d',
    found: [[1, '}']],
  },
  {
    name: 'carries a closing brace left over after an expression',
    value: '{$x}}e',
    found: [[1, '$x'], [4, '}']],
  },
  {
    name: 'carries every lone closing brace in one value',
    value: 'f}g}{$z}h}',
    found: [[1, '}'], [3, '}'], [5, '$z'], [9, '}']],
  },
  {
    name: 'reads a doubled closing brace as an escaped one',
    value: 'i}} {$x}}}',
    found: [[5, '$x']],
  },
  {
    name: 'encloses nothing in a value carrying no brace',
    value: 'plain output text',
    found: [],
  },
]

/**
 * Parameters paired with the expanded name their `name` holds.
 * @type {Array.<{name: string, input: string, expanded: string}>}
 */
const NAMES = yaml.parsedFromFile(
  path.resolve(__dirname, 'resources', 'expressions', 'names.yaml'),
)

describe('expressions', function() {
  NAMES.forEach((row) => {
    it(row.name, function() {
      assert.equal(
        nameOf(
          nodes(xml.parsedFromString(row.input), '//xsl:param')[0], 'name',
        ),
        row.expanded,
        `cannot expand the name to ${row.expanded}`,
      )
    })
  })

  TEMPLATES.forEach(({name, value, found}) => {
    it(name, function() {
      assert.deepEqual(
        enclosed(value).map(
          (expression) => [expression.offset, expression.value],
        ),
        found,
        `cannot enclose the expressions of "${value}"`,
      )
    })
  })
})
