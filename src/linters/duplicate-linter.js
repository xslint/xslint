/*
 * SPDX-FileCopyrightText: Copyright (c) 2025-2026 Max Trunnikov
 * SPDX-License-Identifier: MIT
 */

/*
 * Two checks of #208's name-resolution tier, judged over the import tree of a
 * whole stylesheet: `duplicate-named-template`, two named templates of one
 * expanded name at one import precedence (XTSE0660), and
 * `duplicate-function`, two functions of one expanded name and arity at one
 * import precedence (XTSE0770). From XSLT 2.0 a declaration of the key
 * standing higher excuses the clash, and one a `use-when` may drop is not
 * compared. A library no entry point reaches is left alone, since its
 * importer may override what it declares.
 */

const {importsOf} = require('../import-graph')
const {heldOf, rankedOf, repeatsOf, xslt} = require('../precedence')
const {wholeOf} = require('../roots')
const {metaOf, suppressed} = require('../checks')
const {conditional} = require('../conditions')
const {DECIMAL, MODERN, since, versionOf} = require('../xsl-version')
const {logger} = require('../logger')

/**
 * Name of the check on a named template declared twice.
 * @type {string}
 */
const TEMPLATE = 'duplicate-named-template'

/**
 * Name of the check on a function declared twice.
 * @type {string}
 */
const FUNCTION = 'duplicate-function'

/**
 * Names of the checks this linter owns.
 * @type {Array.<string>}
 */
const names = [TEMPLATE, FUNCTION]

/**
 * Defect metadata of each check, by its name, worded for a declaration and
 * for an include pulling its module in again.
 * @type {{[check: string]: {severity: string, message: string,
 *  included: string}}}
 */
const META = {[TEMPLATE]: metaOf(TEMPLATE), [FUNCTION]: metaOf(FUNCTION)}

/**
 * What a check compares: the declarations of a level it reads, and the keys
 * two of them may clash under, a template's expanded name or a function's
 * name and each arity a `use-when` on its parameters leaves it.
 * @type {{[check: string]: {declared: function(object): Array.<object>,
 *  keysOf: function(object): Array.<string>}}}
 */
const KINDS = {
  [TEMPLATE]: {
    declared: (level) => level.templates,
    keysOf: ({name}) => [name],
  },
  [FUNCTION]: {
    declared: (level) => level.functions,
    keysOf: ({name, element}) => {
      const params = Array.from(element.childNodes)
        .filter((one) => xslt(one, ['param']))
      const fixed = params.filter((one) => !conditional(one)).length
      return [fixed]
        .concat(params.filter(conditional).map((one, at) => fixed + at + 1))
        .map((arity) => `${name}#${arity}`)
    },
  },
}

/**
 * The clashes one check finds in a whole tree, levels read from the highest
 * precedence down, a declaration compared where one key is certain. From
 * XSLT 2.0 a declaration of the key standing higher excuses a clash; xsltproc
 * refuses one all the same, so a tree whose entry declares a version below
 * 2.0 answers for it, and one declaring none or no decimal does not (#851).
 * @param {string} check - The check asking
 * @param {string} entry - The entry point of the tree
 * @param {object} held - The corpus, and the levels read, as `levelOf` takes
 * @return {Array.<{element: Element, wording: string}>} - The clashes
 */
const clashesOf = function(check, entry, held) {
  const higher = new Set()
  const version = versionOf(held.documents.get(entry))
  const strict = DECIMAL.test(version) && !since(version, MODERN)
  const {declared, keysOf} = KINDS[check]
  return rankedOf(entry, true, [entry], held).reverse()
    .flatMap(({level, sure}) => {
      const keyed = declared(level).map((one) => ({...one, keys: keysOf(one)}))
      const clashing = repeatsOf(
        keyed
          .filter((one) => sure && one.sure && one.keys.length === 1)
          .map((one) => ({...one, key: one.keys[0]})),
        held.targets,
      ).filter(({one}) => strict || !higher.has(one.key))
      keyed.flatMap(({keys}) => keys).forEach((key) => higher.add(key))
      return clashing
    })
}

/**
 * Defects for every declaration a whole tree repeats at one import
 * precedence, once each however many trees do, in the order of the corpus.
 * Functions are XSLT 2.0's, so a tree whose entry declares less has none.
 * @param {string} check - The check asking
 * @param {Array.<{file: string, xsl: Document}>} corpus - Parsed stylesheets
 * @param {object} held - The corpus, as `heldOf` reads it
 * @param {Array.<Array.<string>>} wholes - The files of each whole tree
 * @return {Array.<object>} - Defects found
 */
const defectsOf = function(check, corpus, held, wholes) {
  const clashing = new Map(
    wholes
      .filter((tree) => check === TEMPLATE ||
        since(versionOf(held.documents.get(tree[0])), MODERN))
      .flatMap((tree) => clashesOf(check, tree[0], held))
      .map(({element, wording}) => [element, wording]),
  )
  return corpus.flatMap(({file, xsl}) =>
    Array.from(xsl.documentElement.childNodes)
      .filter((child) => clashing.has(child))
      .map((element) => ({
        name: check,
        severity: META[check].severity,
        message: META[check][clashing.get(element)],
        file: file,
        line: element.lineNumber,
        pos: element.columnNumber,
      })))
}

/**
 * Lint the corpus for a named template, or a function, declared twice at one
 * import precedence.
 * @param {Array.<{file: string, content: string, xsl: Document}>} corpus -
 *  Parsed stylesheets
 * @param {Array.<string>} suppressions - Array of suppressed checks
 * @return {{name: string, severity: string, message: string, file: string,
 *  line: number, pos: number}[]} - Defects found
 */
const lintByDuplicate = function(corpus, suppressions = []) {
  logger.debug(`Duplicate declaration linting started`)
  const asked = names.filter((name) => !suppressed(name, suppressions))
  let defects = []
  if (asked.length > 0) {
    const imports = importsOf(corpus)
    const held = heldOf(corpus, imports)
    const wholes = wholeOf(corpus, imports)
    defects = asked.flatMap(
      (check) => defectsOf(check, corpus, held, wholes),
    )
  }
  logger.debug(`Found ${defects.length} duplicate declaration defects`)
  return defects
}

module.exports = {
  lintByDuplicate,
  names,
}
