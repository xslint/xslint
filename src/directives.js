/*
 * SPDX-FileCopyrightText: Copyright (c) 2025-2026 Max Trunnikov
 * SPDX-License-Identifier: MIT
 */

const {placeAt} = require('./source')
const {GAP, GAPS, WHITESPACE} = require('./tokens')

/**
 * Directive keywords and the scope each one covers: the whole file, the line
 * after the comment, or the comment's own line.
 * @type {{FILE: string, NEXT_LINE: string, LINE: string}}
 */
const TYPES = {
  FILE: 'disable-file',
  NEXT_LINE: 'disable-next-line',
  LINE: 'disable-line',
}

/**
 * Inline suppression directives, written as XML comments. Rule names are
 * optional and space-separated; with none, the directive covers every rule at
 * its location. NEXT_LINE precedes LINE in the alternation so the longer
 * keyword wins.
 * @type {RegExp}
 */
const DIRECTIVE = new RegExp(
  [
    `<!--${GAP}*xslint-(`,
    [TYPES.FILE, TYPES.NEXT_LINE, TYPES.LINE].join('|'),
    `)([a-z0-9${WHITESPACE}-]*)-->`,
  ].join(''),
  'g',
)

/**
 * Matches a CDATA section, whose text is data and never holds a comment.
 * @type {RegExp}
 */
const CDATA = /<!\[CDATA\[[^]*?(?:\]\]>|$)/g

/**
 * Inline directives found in a stylesheet's raw text, each with the line it
 * ends on and the rule names it names.
 * @param {string} content - Raw stylesheet text
 * @return {Array.<{type: string, line: number, names: Array.<string>}>} -
 *  Directives in the order they appear
 */
const directivesFrom = function(content) {
  const directives = []
  const spans = Array.from(
    content.matchAll(CDATA),
    (cdata) => [cdata.index, cdata.index + cdata[0].length],
  )
  for (const match of content.matchAll(DIRECTIVE)) {
    if (spans.some(([from, to]) => match.index >= from && match.index < to)) {
      continue
    }
    directives.push({
      type: match[1],
      line: placeAt(content, match.index + match[0].length).line,
      names: match[2].trim().split(GAPS).filter((name) => name.length > 0),
    })
  }
  return directives
}

/**
 * Whether a single directive covers given defect. A directive with no names
 * covers every rule; otherwise only the ones it names. A defect in a value
 * that wraps is reported on the line it truly occupies, which no comment can
 * sit above, so the directive reaches from the line the holding element opens
 * on, `from`, down to the defect itself.
 * @param {{type: string, line: number, names: Array.<string>}} directive -
 *  Directive to test
 * @param {{name: string, line: number, from: number}} defect - Defect to test
 * @return {boolean} - True when the directive covers the defect
 */
const covers = function(directive, defect) {
  const named = directive.names.length === 0 ||
    directive.names.includes(defect.name)
  let covered = directive.line
  if (directive.type === TYPES.NEXT_LINE) {
    covered = directive.line + 1
  }
  return named && (directive.type === TYPES.FILE ||
    (covered >= (defect.from || defect.line) && covered <= defect.line))
}

/**
 * Whether any directive suppresses given defect.
 * @param {Array.<{type: string, line: number, names: Array.<string>}>}
 *  directives - Directives from the defect's file
 * @param {{name: string, line: number}} defect - Defect to test
 * @return {boolean} - True when a directive suppresses the defect
 */
const suppresses = function(directives, defect) {
  return directives.some((directive) => covers(directive, defect))
}

/**
 * Directives that suppressed none of given defects, so they sit over code that
 * no longer triggers what they silence.
 * @param {Array.<{type: string, line: number, names: Array.<string>}>}
 *  directives - Directives from a file
 * @param {Array.<{name: string, line: number}>} defects - Defects of that file
 * @return {Array.<{type: string, line: number, names: Array.<string>}>} -
 *  The directives that covered nothing
 */
const unused = function(directives, defects) {
  return directives.filter(
    (directive) => !defects.some((defect) => covers(directive, defect)),
  )
}

module.exports = {
  directivesFrom,
  suppresses,
  unused,
}
