/*
 * SPDX-FileCopyrightText: Copyright (c) 2025-2026 Max Trunnikov
 * SPDX-License-Identifier: MIT
 */

const {hollow, parseOf, raised} = require('../syntax')
const {expressionsOf} = require('../attributes')
const {defect, suppressed} = require('../checks')
const {kinds} = require('../resources/checks.json')
const {logger} = require('../logger')
const {NAMING} = require('../tokens')

/**
 * Name of the check reporting an expression no version of the language admits,
 * which is a mistake in the text and nowhere else.
 * @type {string}
 */
const MALFORMED = 'invalid-xpath-expression'

/**
 * Name of the check reporting one a later version admits than the version in
 * force where it stands, which is a promise the stylesheet breaks rather than
 * a mistake in the text: the same characters are a different language under a
 * different version, so the expression and the `version` disagree and either
 * one of them can be the thing that moves (#925).
 * @type {string}
 */
const RAISED = 'syntax-newer-than-xslt-version'

/**
 * Names of the checks this validator owns.
 * @type {Array.<string>}
 */
const names = [MALFORMED, RAISED]

/**
 * Defect metadata of the two checks, keyed by name.
 * @type {{[check: string]: {severity: string, message: string}}}
 */
const META = {
  [MALFORMED]: kinds.validation[MALFORMED],
  [RAISED]: kinds.validation[RAISED],
}

/**
 * A reference to an entity left unresolved in a parsed expression — one
 * declared in a DTD never read, reaching itself, or past what entities may
 * add (#1044). Such an expression cannot be validated (`&` is not an XPath
 * operator), so it is neither reported nor kept: reporting it would be a
 * false positive over a resolution gap.
 * @type {RegExp}
 */
const UNRESOLVED = new RegExp(`&${NAMING};`, 'u')

/**
 * Validate every Xpath expression in the corpus, splitting the valid ones out
 * for the expression linters to consume from the rest, which become defects.
 * Every expression means every one `expressionsOf` yields (#589), and what this
 * hands on is the whole of what those linters are staged over (#750). A refusal
 * the version in force is the whole cause of is reported apart (#631, #925).
 * @param {Array.<{file: string, content: string, xsl: Document}>} corpus -
 *  Parsed stylesheets
 * @param {Array.<string>} suppressions - Array of suppressed checks
 * @return {{expressions: Array.<{source: object, found: object}>, defects:
 *  {name: string, severity: string, message: string, file: string,
 *  line: number, pos: number}[]}} - Valid expressions and defects found
 */
const validate = function(corpus, suppressions = []) {
  logger.debug(`Xpath validation started`)
  const expressions = []
  const defects = []
  for (const source of corpus) {
    let skipped = 0
    for (const found of expressionsOf(source.xsl).filter(
      (one) => !hollow(one),
    )) {
      const reading = parseOf(found)
      if (reading.fault === '') {
        expressions.push({source: source, found: found})
      } else if (UNRESOLVED.test(found.node.nodeValue)) {
        skipped++
      } else {
        let check = MALFORMED
        if (raised(found)) {
          check = RAISED
        }
        if (!suppressed(check, suppressions)) {
          defects.push(defect(check, META[check], source, found, reading.at))
        }
      }
    }
    if (skipped > 0) {
      logger.info(
        [
          `Skipped ${skipped} expression(s) in ${source.file} holding an`,
          'entity reference left unexpanded, as undeclared in what this run',
          'read, reaching itself, or past the bound on what entities may add',
        ].join(' '),
      )
    }
  }
  logger.debug(`Found ${defects.length} expressions the version in force refuses`)
  return {expressions: expressions, defects: defects}
}

module.exports = {
  validate,
  names,
}
