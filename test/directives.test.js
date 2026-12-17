/*
 * SPDX-FileCopyrightText: Copyright (c) 2025-2026 Max Trunnikov
 * SPDX-License-Identifier: MIT
 */

const {directivesFrom, suppresses, unused} = require('../src/directives')
const assert = require('assert')

/**
 * Cases where the first directive parsed from a text has an expected shape.
 * @type {Array.<{name: string, text: string, expected: object}>}
 */
const PARSED = [
  {
    name: 'reads a disable-next-line directive with its line and names',
    text: 'a\nb\n<!-- xslint-disable-next-line short-names -->\n',
    expected: {
      type: 'disable-next-line', line: 3, end: 3, names: ['short-names'],
    },
  },
  {
    name: 'reads both lines of a wrapped disable-next-line directive',
    text: 'a\n<!-- xslint-disable-next-line\n  short-names -->\n',
    expected: {
      type: 'disable-next-line', line: 2, end: 3, names: ['short-names'],
    },
  },
  {
    name: 'reads the opening line of a wrapped disable-line directive',
    text: '<a/> <!-- xslint-disable-line\n  short-names -->\n',
    expected: {type: 'disable-line', line: 1, end: 2, names: ['short-names']},
  },
  {
    name: 'reads a nameless disable-file directive as covering everything',
    text: '<!-- xslint-disable-file -->\n',
    expected: {type: 'disable-file', line: 1, end: 1, names: []},
  },
  {
    name: 'counts a line ended by a bare carriage return',
    text: 'a\rb\r<!-- xslint-disable-line -->\r',
    expected: {type: 'disable-line', line: 3, end: 3, names: []},
  },
  {
    name: 'counts a line ended by a carriage return and a line feed once',
    text: 'a\r\nb\r\n<!-- xslint-disable-line -->\r\n',
    expected: {type: 'disable-line', line: 3, end: 3, names: []},
  },
]

/**
 * Cases where directives do or do not suppress a defect.
 * @type {Array.<{name: string, directives: Array.<object>, defect: object,
 *  expected: boolean}>}
 */
const SUPPRESSED = [
  {
    name: 'suppresses a defect on the line after a disable-next-line',
    directives: [
      {type: 'disable-next-line', line: 3, end: 3, names: ['short-names']},
    ],
    defect: {name: 'short-names', line: 4},
    expected: true,
  },
  {
    name: 'suppresses a defect on the line after a wrapped disable-next-line',
    directives: [
      {type: 'disable-next-line', line: 7, end: 9, names: ['short-names']},
    ],
    defect: {name: 'short-names', line: 10},
    expected: true,
  },
  {
    name: 'suppresses a defect on the opening line of a wrapped disable-line',
    directives: [
      {type: 'disable-line', line: 12, end: 13, names: ['short-names']},
    ],
    defect: {name: 'short-names', line: 12},
    expected: true,
  },
  {
    name: 'does not suppress a defect the directive does not name',
    directives: [
      {type: 'disable-next-line', line: 3, end: 3, names: ['short-names']},
    ],
    defect: {name: 'unused-variable', line: 4},
    expected: false,
  },
  {
    name: 'suppresses any defect in the file for a disable-file',
    directives: [{type: 'disable-file', line: 1, end: 1, names: []}],
    defect: {name: 'anything', line: 99},
    expected: true,
  },
  {
    name: 'does not suppress a defect on another line',
    directives: [{type: 'disable-line', line: 5, end: 5, names: []}],
    defect: {name: 'short-names', line: 6},
    expected: false,
  },
]

/**
 * Cases where a directive is or is not reported as unused.
 * @type {Array.<{name: string, directives: Array.<object>,
 *  defects: Array.<object>, expected: Array.<object>}>}
 */
const UNUSED = [
  {
    name: 'reports a directive that covers no defect as unused',
    directives: [
      {type: 'disable-next-line', line: 3, end: 3, names: ['short-names']},
    ],
    defects: [{name: 'short-names', line: 9}],
    expected: [
      {type: 'disable-next-line', line: 3, end: 3, names: ['short-names']},
    ],
  },
  {
    name: 'does not report a directive that covers a defect as unused',
    directives: [
      {type: 'disable-next-line', line: 3, end: 3, names: ['short-names']},
    ],
    defects: [{name: 'short-names', line: 4}],
    expected: [],
  },
]

describe('directives', function() {
  PARSED.forEach(({name, text, expected}) => {
    it(name, function() {
      assert.deepStrictEqual(directivesFrom(text)[0], expected)
    })
  })
  SUPPRESSED.forEach(({name, directives, defect, expected}) => {
    it(name, function() {
      assert.equal(Boolean(suppresses(directives, defect)), expected)
    })
  })
  UNUSED.forEach(({name, directives, defects, expected}) => {
    it(name, function() {
      assert.deepStrictEqual(unused(directives, defects), expected)
    })
  })
})
