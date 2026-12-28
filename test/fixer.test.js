/*
 * SPDX-FileCopyrightText: Copyright (c) 2025-2026 Max Trunnikov
 * SPDX-License-Identifier: MIT
 */

const {fixed, settled} = require('../src/fixer')
const assert = require('assert')

/**
 * Cases where two fixes contend for one span, with the text the winner leaves
 * behind. The loser is listed first, so a run that merely keeps the order it
 * was given fails.
 * @type {Array.<{name: string, content: string, fixes: Array.<object>,
 *  after: string}>}
 */
const CONTENDING = [
  {
    name: 'cannot apply a fix that overlaps an accepted one',
    content: 'XYZ',
    fixes: [
      {name: 'inner', fix: {line: 1, col: 2, value: 'YZ', replacement: 'W'}},
      {name: 'outer', fix: {line: 1, col: 1, value: 'XYZ', replacement: 'Q'}},
    ],
    after: 'Q',
  },
  {
    name: 'should prefer the wider of two fixes that start together',
    content: 'XYZ',
    fixes: [
      {name: 'narrow', fix: {line: 1, col: 1, value: 'X', replacement: 'Q'}},
      {name: 'wider', fix: {line: 1, col: 1, value: 'XYZ', replacement: 'W'}},
    ],
    after: 'W',
  },
]
/**
 * A stand-in for `lint` that flags every place `value` starts in a source,
 * overlaps included, offering `replacement` there, so the passes of `settled`
 * run without a stylesheet to parse.
 * @param {string} value - Text to flag
 * @param {string} replacement - What each flagged run becomes
 * @return {function(Array.<{file: string, content: string}>): Array.<object>}
 *  - The linter
 */
const flagging = function(value, replacement) {
  return (sources) => sources.flatMap(
    (source) => [...source.content]
      .map((char, index) => index)
      .filter((index) => source.content.startsWith(value, index))
      .map((index) => ({
        file: source.file,
        name: 'run',
        fix: {line: 1, col: index + 1, value: value, replacement: replacement},
      })),
  )
}

/**
 * A stand-in for `lint` that walks a source along `chain`, flagging the whole
 * of a text the chain holds before its last and replacing it with the next.
 * @param {Array.<string>} chain - The texts in the order the fixes visit them
 * @return {function(Array.<{file: string, content: string}>): Array.<object>}
 *  - The linter
 */
const chaining = function(chain) {
  return (sources) => sources
    .filter((source) => chain.slice(0, -1).includes(source.content))
    .map((source) => ({
      file: source.file,
      name: 'step',
      fix: {
        line: 1,
        col: 1,
        value: source.content,
        replacement: chain[chain.indexOf(source.content) + 1],
      },
    }))
}

/**
 * Lint one source with a stand-in, then settle its fixes.
 * @param {string} content - The source
 * @param {function(Array.<object>): Array.<object>} linted - The stand-in
 * @return {{contents: Map.<string, string>, applied: Array.<object>,
 *  remaining: Array.<object>}} - What `settled` returns
 */
const settling = function(content, linted) {
  const sources = [{file: 'a.xsl', content: content}]
  return settled(sources, linted(sources), linted, false)
}
describe('fixer', function() {
  it('should collapse a run whose span it can verify', function() {
    assert.equal(
      fixed(
        [{file: 'a.xsl', content: 'X  Y'}],
        [{file: 'a.xsl', fix: {line: 1, col: 2, value: '  ', replacement: ' '}}],
      ).contents.get('a.xsl'),
      'X Y',
    )
  })
  it('cannot fix a run whose span no longer matches', function() {
    assert.ok(
      !fixed(
        [{file: 'a.xsl', content: 'X  Y'}],
        [{
          file: 'a.xsl',
          name: 'redundant-whitespace',
          fix: {line: 1, col: 2, value: 'ZZ', replacement: ' '},
        }],
      ).contents.has('a.xsl'),
    )
  })
  it('should fix an expression a tab crosses in an attribute', function() {
    assert.equal(
      fixed(
        [{file: 'a.xsl', content: 'a="X\tY"'}],
        [{file: 'a.xsl', fix: {line: 1, col: 4, value: 'X Y', replacement: 'Z'}}],
      ).contents.get('a.xsl'),
      'a="Z"',
    )
  })
  it('cannot fix a defect that belongs to another file', function() {
    assert.deepEqual(
      fixed(
        [{file: 'a.xsl', content: 'X  Y'}],
        [{file: 'b.xsl', fix: {line: 1, col: 2, value: '  ', replacement: ' '}}],
      ).applied,
      [],
    )
  })
  it('cannot fix a run that reaches past the end of the file', function() {
    assert.ok(
      !fixed(
        [{file: 'a.xsl', content: 'X'}],
        [{file: 'a.xsl', fix: {line: 1, col: 1, value: 'XY', replacement: 'Z'}}],
      ).contents.has('a.xsl'),
    )
  })
  CONTENDING.forEach(({name, content, fixes, after}) => {
    it(name, function() {
      assert.equal(
        fixed(
          [{file: 'a.xsl', content: content}],
          fixes.map((defect) => ({file: 'a.xsl', ...defect})),
        ).contents.get('a.xsl'),
        after,
      )
    })
  })
  it('cannot count a skipped overlapping fix as applied', function() {
    assert.deepEqual(
      fixed(
        [{file: 'a.xsl', content: 'XYZ'}],
        CONTENDING[0].fixes.map((defect) => ({file: 'a.xsl', ...defect})),
      ).applied.map((defect) => defect.name),
      ['outer'],
    )
  })
  it('should apply in a later pass a fix an overlap held back', function() {
    assert.equal(
      settling('XXXXXXXX', flagging('XX', 'X')).contents.get('a.xsl'), 'X',
    )
  })
  it('should count the fixes of every pass as applied', function() {
    assert.equal(settling('XXXX', flagging('XX', 'X')).applied.length, 3)
  })
  it('cannot report a defect a later pass fixed', function() {
    assert.deepEqual(settling('QXXXQ', flagging('XX', 'X')).remaining, [])
  })
  it('cannot fix a file back into text it held before', function() {
    assert.equal(
      settling('ab', chaining(['ab', 'cd', 'ab'])).contents.get('a.xsl'), 'cd',
    )
  })
  it('cannot fix past ten passes', function() {
    assert.equal(
      settling(
        'step 0',
        chaining([...Array(13).keys()].map((index) => `step ${index}`)),
      ).contents.get('a.xsl'),
      'step 10',
    )
  })
  it('should settle one file while another undoes its own fixes', function() {
    const sources = [
      {file: 'a.xsl', content: 'ab'},
      {file: 'b.xsl', content: 'XXXXXXXX'},
    ]
    const linted = (current) => chaining(['ab', 'cd', 'ab'])(current)
      .concat(flagging('XX', 'X')(current))
    assert.equal(
      settled(sources, linted(sources), linted, false).contents.get('b.xsl'),
      'X',
    )
  })
  it('should keep the last text a file can take', function() {
    const sources = [{file: 'a.xsl', content: 'step 1'}]
    const linted = chaining(['step 1', 'step 2', 'step 3'])
    assert.equal(
      settled(
        sources, linted(sources), linted, false,
        (file, content) => content !== 'step 3',
      ).contents.get('a.xsl'),
      'step 2',
      'writes a text the file cannot take',
    )
  })
  it('cannot count as applied a fix that brings a file back', function() {
    assert.equal(
      settling('ab', chaining(['ab', 'cd', 'ab'])).applied.length, 1,
    )
  })
  it('cannot rewrite a file no fix reaches', function() {
    assert.ok(!settling('YYY', flagging('XX', 'X')).contents.has('a.xsl'))
  })
})
