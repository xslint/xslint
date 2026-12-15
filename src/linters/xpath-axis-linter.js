/*
 * SPDX-FileCopyrightText: Copyright (c) 2025-2026 Max Trunnikov
 * SPDX-License-Identifier: MIT
 */

const {tokenized, TOKENS, TRIVIA} = require('../tokens')
const {gathered, tokensOf} = require('../syntax')
const {metaOf, suppressed, defect} = require('../checks')
const {MODERN, since} = require('../xsl-version')
const {logger} = require('../logger')

/**
 * Name of the check this linter owns.
 * @type {string}
 */
const CHECK = 'unabbreviated-axis'

/**
 * Defect metadata of the check.
 * @type {{severity: string, message: string}}
 */
const META = metaOf(CHECK)

/**
 * Defect metadata of an abbreviation the configuration prefers spelled out,
 * which reads the check's `verbose` wording, the fault running the other way
 * (#1172).
 * @type {{severity: string, message: string}}
 */
const SPELLED = {...META, message: META.verbose}

/**
 * The pairs a configuration may prefer spelled out, read off the `prefer`
 * option the check declares. `self` is not one: from 2.0 `.` may be an atomic
 * item, where `self::node()` is a type error (#1172).
 * @type {Array.<string>}
 */
const PAIRS = Object.keys(META.options.prefer)

/**
 * Names of the checks this linter owns.
 * @type {Array.<string>}
 */
const names = [CHECK]

/**
 * The abbreviation each axis specifier collapses to on its own, whatever node
 * test follows, bar one of `UNCHILDED` behind `child::`. What is replaced is
 * measured by `spans`: the token carries the gap in front of the colons and
 * `spans` reaches the one behind them, so a spaced `child ::  a` is stripped
 * in full from either side.
 * @type {{[type: string]: {replacement: string, pair: string}}}
 */
const SHORT = {
  [TOKENS.CHILD]: {replacement: '', pair: 'child'},
  [TOKENS.ATTRIBUTE]: {replacement: '@', pair: 'attribute'},
}

/**
 * The abbreviation each axis collapses to when — and only when — its node test
 * is `node()`, in which case the whole step goes. The same axis before any
 * other node test names a kind of node rather than every one, so it keeps its
 * longhand.
 * @type {{[type: string]: {replacement: string, pair: string}}}
 */
const STEP = {
  [TOKENS.PARENT]: {replacement: '..', pair: 'parent'},
  [TOKENS.SELF]: {replacement: '.', pair: 'self'},
}

/**
 * The longhand each abbreviated step opening with one of these spells out to.
 * XPath defines `..` as `parent::node()`, so a predicate behind it filters the
 * same nodes either way.
 * @type {{[type: string]: {replacement: string, pair: string}}}
 */
const LONG = {
  [TOKENS.AT]: {replacement: 'attribute::', pair: 'attribute'},
  [TOKENS.DOUBLE_DOT]: {replacement: 'parent::node()', pair: 'parent'},
}

/**
 * The token kinds a node test opens with: a name, a wildcard, or the braced
 * URI of a name XPath 3.0 writes inline. A step opening with one names no axis.
 * @type {Array.<string>}
 */
const TESTS = [TOKENS.NAME, TOKENS.MULTI, TOKENS.URI]

/**
 * The kind tests a step naming no axis does not take the child axis by. XPath
 * 2.0 gives an attribute test the attribute axis and 3.0 a namespace test the
 * namespace one, and a pattern opening with a document test matches by the self
 * axis, so `child::` before any of them would select nothing.
 * @type {Array.<string>}
 */
const UNCHILDED = [
  'attribute', 'schema-attribute', 'namespace-node', 'document-node',
]

/**
 * Whether a node test is one of `UNCHILDED`: a name of the list, and the
 * parenthesis that makes it a kind test rather than an element of that name.
 * @param {Array.<{type: string, value: string}>} solid - The tokens that carry
 *  meaning, from the node test on
 * @return {boolean} - True when the test may take another axis than child
 */
const unchilded = function(solid) {
  return UNCHILDED.includes(solid[0].value) &&
    solid[1]?.type === TOKENS.LPAREN
}

/**
 * The first two tokens behind the one at the given index that carry meaning,
 * the whitespace and comments XPath allows between them stepped over. The
 * walk stops at the second, so no expression is read whole once per axis.
 * @param {Array.<{type: string, value: string, start: number}>} tokens - Tokens
 * @param {number} index - Index of the token to read past
 * @return {Array.<{type: string, value: string, start: number}>} - The two,
 *  or fewer where the expression ends first
 */
const ahead = function(tokens, index) {
  const solid = []
  let at = index + 1
  while (at < tokens.length && solid.length < 2) {
    if (!TRIVIA.includes(tokens[at].type)) {
      solid.push(tokens[at])
    }
    at++
  }
  return solid
}

/**
 * How many significant tokens a `node()` test and the bracket that may follow
 * it come to: the name, the two parentheses, and the bracket. A run of
 * whitespace may precede each, so twice that bounds the slice they sit in.
 * @type {number}
 */
const SPAN = 4

/**
 * Offset just past the axis at the given token index, counting in any
 * whitespace behind its colons. XPath allows a gap there and it belongs to the
 * axis rather than the node test, so shortening `attribute::  name` takes the
 * gap with it. A gap the source wrote as a line break cannot be told apart
 * here, so such a fix is declined rather than misapplied (#629).
 * @param {Array.<{type: string, value: string, start: number}>} tokens - Tokens
 * @param {number} index - Index of the axis token
 * @return {number} - Offset just past the axis and the gap behind it
 */
const spans = function(tokens, index) {
  const gap = tokens[index + 1]
  const axis = tokens[index]
  let past = axis.start + axis.value.length
  if (gap !== undefined && gap.type === TOKENS.WHITESPACE) {
    past = gap.start + gap.value.length
  }
  return past
}

/**
 * The `node()` test that follows the axis token at the given index, or null
 * when the axis carries another node test. The whitespace XPath allows between
 * the pieces is insignificant, so `node ( )` names the same test as `node()`.
 * A predicate on the step is reported alongside, because the abbreviations are
 * not free to take one everywhere.
 * @param {Array.<{type: string, value: string, start: number}>} tokens - Tokens
 * @param {number} index - Index of the axis token
 * @return {?{end: number, predicated: boolean}} - Where it ends, and its shape
 */
const afterNode = function(tokens, index) {
  const rest = tokens.slice(index + 1, index + 1 + SPAN * 2).filter(
    (token) => token.type !== TOKENS.WHITESPACE,
  )
  const shaped = rest.length >= 3 &&
    rest[0].type === TOKENS.NAME && rest[0].value === 'node' &&
    rest[1].type === TOKENS.LPAREN && rest[2].type === TOKENS.RPAREN
  let node = null
  if (shaped) {
    node = {
      end: rest[2].start + 1,
      predicated: rest.length > 3 && rest[3].type === TOKENS.LBRACKET,
    }
  }
  return node
}

/**
 * Abbreviable axis specifiers, each with its offset and the fix shortening it,
 * or none where the short form cannot stand there: `child::` drops away before
 * any test but one of `UNCHILDED`, `attribute::` becomes `@`, `parent::node()`
 * `..` and `self::node()` `.`. `self::node()[1]` is reported only on a 1.0
 * sheet, `.[1]` being a syntax error, and a longhand step in a pattern never.
 * @param {string} expression - Xpath expression or pattern
 * @param {boolean} modern - Whether the stylesheet declares XSLT 2.0 or later
 * @param {boolean} pattern - Whether the expression is a pattern, which has no
 *  abbreviated step to offer, so a longhand one there is not a defect at all
 * @return {Array.<{offset: number, fix: ?object, pair: string}>} - Axes,
 *  their fixes, and the pair each belongs to
 */
const abbreviable = function(expression, modern, pattern) {
  const tokens = tokenized(expression)
  const found = []
  tokens.forEach((token, index) => {
    let step = null
    if (STEP[token.type]) {
      step = afterNode(tokens, index)
    }
    const kept = token.type === TOKENS.CHILD && unchilded(ahead(tokens, index))
    if (SHORT[token.type] && !kept) {
      found.push({
        offset: token.start,
        fix: {
          value: expression.slice(token.start, spans(tokens, index)),
          replacement: SHORT[token.type].replacement,
        },
        pair: SHORT[token.type].pair,
      })
    } else if (step !== null && !pattern) {
      let fix
      if (!step.predicated || modern) {
        fix = {
          value: expression.slice(token.start, step.end),
          replacement: STEP[token.type].replacement,
        }
      }
      found.push({offset: token.start, fix: fix, pair: STEP[token.type].pair})
    }
  })
  return found
}

/**
 * The longhand a step spells out to, or none where it names its axis already or
 * is `.`. A step opening with a node test takes `child::` before it, unless the
 * test is one of `UNCHILDED` and so takes another axis.
 * @param {Array.<{type: string, value: string}>} solid - The step's tokens
 *  that carry meaning, the first two of which decide it
 * @return {?{replacement: string, pair: string}} - The longhand, or null
 */
const longhandOf = function(solid) {
  const [first] = solid
  let long = LONG[first.type] ?? null
  if (TESTS.includes(first.type) && !unchilded(solid)) {
    long = {replacement: `child::${first.value}`, pair: 'child'}
  }
  return long
}

/**
 * The abbreviated steps of an expression whose pair the configuration prefers
 * spelled out, read off its tree, each with the fix rewriting the token the
 * step opens with into its longhand. `..` in a pattern is held back wherever
 * `parent::node()` is, so the two directions agree on what a pattern holds. A
 * run preferring no pair spelled out walks no tree.
 * @param {{node: Node, expression: string, pattern: boolean}} found - The
 *  expression, whole, as `expressionsOf` yields it
 * @param {Array.<string>} verbose - The pairs preferred spelled out
 * @return {Array.<{offset: number, fix: object}>} - Steps and their fixes
 */
const spelled = function(found, verbose) {
  const steps = []
  if (verbose.length > 0) {
    for (const step of gathered(found, ['step'])) {
      const solid = tokensOf(found, step)
        .filter((token) => !TRIVIA.includes(token.type))
      const long = longhandOf(solid)
      if (long !== null && verbose.includes(long.pair) &&
        !(found.pattern && long.pair === 'parent')) {
        steps.push({
          offset: solid[0].start,
          fix: {value: solid[0].value, replacement: long.replacement},
        })
      }
    }
  }
  return steps
}

/**
 * Lint the valid expressions for axes spelled in the form the configuration
 * does not prefer, one defect per occurrence with the fix that rewrites it: a
 * longhand with a shorter form by default, and an abbreviation where the
 * check's `prefer` option sets its pair to `verbose` (#1172).
 * @param {Array.<{source: object, found: object}>} expressions - The valid
 *  expressions the validator kept, each paired with the file it came from
 * @param {Array.<string>} suppressions - Array of suppressed checks
 * @param {{[check: string]: object}} options - The options of each check
 * @return {{name: string, severity: string, message: string, file: string,
 *  line: number, pos: number, fix: object}[]} - Defects found
 */
const lintByAxis = function(expressions, suppressions = [], options = {}) {
  logger.debug(`Axis linting started`)
  const defects = []
  const prefer = options[CHECK]?.prefer ?? {}
  const verbose = PAIRS.filter((pair) => prefer[pair] === 'verbose')
  if (!suppressed(CHECK, suppressions)) {
    for (const {source, found} of expressions) {
      const axes = abbreviable(
        found.expression, since(found.version, MODERN), found.pattern,
      )
        .filter((axis) => !verbose.includes(axis.pair))
        .map((axis) => ({...axis, meta: META}))
        .concat(
          spelled(found, verbose).map((step) => ({...step, meta: SPELLED})),
        )
        .sort((one, two) => one.offset - two.offset)
      for (const {offset, fix, meta} of axes) {
        defects.push(defect(CHECK, meta, source, found, offset, fix))
      }
    }
  }
  logger.debug(`Found ${defects.length} unabbreviated axis defects`)
  return defects
}

module.exports = {
  lintByAxis,
  names,
}
