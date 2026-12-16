/*
 * SPDX-FileCopyrightText: Copyright (c) 2025-2026 Max Trunnikov
 * SPDX-License-Identifier: MIT
 */

const {calls, gathered, offsetOf, tokensOf} = require('../syntax')
const {metaOf, suppressed, defect} = require('../checks')
const {FUNCTIONS, KNOWN, admits, rowsOf, since} = require('../xsl-version')
const {conditional} = require('../conditions')
const {TOKENS} = require('../tokens')
const {logger} = require('../logger')

/**
 * Name of the check this linter owns.
 * @type {string}
 */
const CHECK = 'function-newer-than-xslt-version'

/**
 * Defect metadata of the check.
 * @type {{severity: string, message: string}}
 */
const META = metaOf(CHECK)

/**
 * Names of the checks this linter owns.
 * @type {Array.<string>}
 */
const names = [CHECK]

/**
 * The local name a call spells, whatever prefix or braced URI stands before
 * it; `calls` decides whether that name is meant in the function namespace.
 * @param {{node: Node, expression: string, pattern: boolean}} found - Record
 * @param {object} call - A call of its tree
 * @return {string} - The local name of the function it calls
 */
const localOf = function(found, call) {
  const [first, second] = tokensOf(found, call)
  let local = first.value.slice(first.value.indexOf(':') + 1)
  if (first.type === TOKENS.URI) {
    local = second.value
  }
  return local
}

/**
 * Whether a call names a standard function the version in force lacks at its
 * arity and a later version defines: no row of `FUNCTIONS` up to that version
 * admits it and some row does. A name no row holds is left to a check of its
 * own, and a version nobody can place opens no row at all.
 * @param {{node: Node, expression: string, pattern: boolean, version: string}}
 *  found - The expression, whole, as `expressionsOf` yields it
 * @param {object} call - A call of its tree
 * @return {boolean} - True when only a later version defines the call
 * @todo #1071:60min Report a call no row of `FUNCTIONS` names, such as
 *  `strng()`, and gate the `map`, `array` and `math` functions XSLT 3.0 adds
 *  outside the default namespace, which this check reads as extensions.
 */
const newer = function(found, call) {
  const name = localOf(found, call)
  const fits = (row) => Object.hasOwn(row, name) &&
    admits(row[name], call.children.length)
  return calls(found, call, name) &&
    !rowsOf(FUNCTIONS, found.version).some(fits) &&
    Object.values(FUNCTIONS).some(fits)
}

/**
 * Whether a `use-when` on the element holding the expression, or on one of its
 * ancestors, may drop it before anything is compiled, so a call it guards may
 * never reach a processor that lacks the function.
 * @param {{node: Node}} found - The expression, as `expressionsOf` yields it
 * @return {boolean} - True when whether it is compiled is not ours to say
 */
const guarded = function(found) {
  let element = found.node.ownerElement ?? found.node.parentNode
  let doubt = false
  while (!doubt && element !== null && element.nodeType === 1) {
    doubt = conditional(element)
    element = element.parentNode
  }
  return doubt
}

/**
 * Lint the valid expressions for a call of a standard function that a later
 * version of XPath or XSLT introduced than the version in force, which a
 * processor of that version refuses to compile. Nothing is judged where no
 * known version is declared, the processor being anyone's guess (#1071).
 * @param {Array.<{source: object, found: object}>} expressions - The valid
 *  expressions the validator kept, each paired with the file it came from
 * @param {Array.<string>} suppressions - Array of suppressed checks
 * @return {{name: string, severity: string, message: string, file: string,
 *  line: number, pos: number}[]} - Defects found
 */
const lintByFunctionVersion = function(expressions, suppressions = []) {
  logger.debug(`Function version linting started`)
  const defects = []
  if (!suppressed(CHECK, suppressions)) {
    for (const {source, found} of expressions) {
      if (since(found.version, KNOWN[0]) && !guarded(found)) {
        for (const call of gathered(found, ['call'])) {
          if (newer(found, call)) {
            defects.push(
              defect(CHECK, META, source, found, offsetOf(found, call)),
            )
          }
        }
      }
    }
  }
  logger.debug(`Found ${defects.length} calls of a function newer than the version in force`)
  return defects
}

module.exports = {
  lintByFunctionVersion,
  names,
}
