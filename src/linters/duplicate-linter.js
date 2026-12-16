/*
 * SPDX-FileCopyrightText: Copyright (c) 2025-2026 Max Trunnikov
 * SPDX-License-Identifier: MIT
 */

/*
 * Two checks of #208's name-resolution tier, judged over the import tree of a
 * whole stylesheet: `duplicate-named-template`, two named templates of one
 * expanded name at one import precedence (XTSE0660), and
 * `duplicate-function`, two functions of one expanded name and arity at one
 * import precedence (XTSE0770). A declaration of the same name standing at a
 * higher precedence excuses the clash, and one a `use-when` may drop is not
 * compared. A library no entry point reaches is left alone, since its
 * importer may override what it declares.
 */

const {importsOf} = require('../import-graph')
const {heldOf, rankedOf, xslt} = require('../precedence')
const {wholeOf} = require('../roots')
const {metaOf, suppressed} = require('../checks')
const {MODERN, since, versionOf} = require('../xsl-version')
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
 * Defect metadata of each check, by its name.
 * @type {{[check: string]: {severity: string, message: string}}}
 */
const META = {[TEMPLATE]: metaOf(TEMPLATE), [FUNCTION]: metaOf(FUNCTION)}

/**
 * What a check compares: the declarations of a level it reads, and the key
 * two of them clash under, a template's expanded name or a function's name
 * and arity.
 * @type {{[check: string]: {declared: function(object): Array.<object>,
 *  keyOf: function(object): string}}}
 */
const KINDS = {
  [TEMPLATE]: {
    declared: (level) => level.templates,
    keyOf: ({name}) => name,
  },
  [FUNCTION]: {
    declared: (level) => level.functions,
    keyOf: ({name, element}) => `${name}#${
      Array.from(element.childNodes).filter((one) => xslt(one, ['param'])).length
    }`,
  },
}

/**
 * The declarations of a level that repeat one in front of them, in
 * declaration order, each at the element it is reported on: where it stands,
 * or the outermost include pulling its module in a second time.
 * @param {Array.<{element: Element, sure: boolean, key: string,
 *  path: Array.<Element>}>} declared - A level's, surely compiled
 * @return {Array.<{element: Element, key: string}>} - Where to report each
 */
const repeated = function(declared) {
  const earlier = new Map()
  return declared.flatMap((one) => {
    const before = earlier.get(one.key) ?? []
    const twin = before.some(({element}) => element === one.element)
    let clashing = []
    if (twin) {
      clashing = [{element: one.path[0], key: one.key}]
    } else if (before.length > 0) {
      clashing = [{element: one.element, key: one.key}]
    }
    earlier.set(one.key, before.concat([one]))
    return clashing
  })
}

/**
 * The clashes one check finds in a whole tree, the levels read from the
 * highest precedence down: a level reports the declarations repeating within
 * it unless a declaration of their key stands higher.
 * @param {string} check - The check asking
 * @param {string} entry - The entry point of the tree
 * @param {object} held - The corpus, and the levels read, as `levelOf` takes
 * @return {Array.<Element>} - The elements to report
 */
const clashesOf = function(check, entry, held) {
  const higher = new Set()
  const {declared, keyOf} = KINDS[check]
  return rankedOf(entry, true, [entry], held).reverse()
    .flatMap(({level, sure}) => {
      const keyed = declared(level).map((one) => ({...one, key: keyOf(one)}))
      const clashing = repeated(keyed.filter((one) => sure && one.sure))
        .filter(({key}) => !higher.has(key))
        .map(({element}) => element)
      keyed.forEach(({key}) => higher.add(key))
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
  const clashing = new Set(
    wholes
      .filter((tree) => check === TEMPLATE ||
        since(versionOf(held.documents.get(tree[0])), MODERN))
      .flatMap((tree) => clashesOf(check, tree[0], held)),
  )
  return corpus.flatMap(({file, xsl}) =>
    Array.from(xsl.documentElement.childNodes)
      .filter((child) => clashing.has(child))
      .map((element) => ({
        name: check,
        severity: META[check].severity,
        message: META[check].message,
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
