/*
 * SPDX-FileCopyrightText: Copyright (c) 2025-2026 Max Trunnikov
 * SPDX-License-Identifier: MIT
 */

/*
 * `unimported-function-call` of #208's name-resolution tier: a call to a
 * function some module of the linted files declares, made from a stylesheet
 * none of whose modules do (XPST0017). A function declared nowhere in the
 * corpus is an extension, a module nobody handed over or a host's, and stays
 * silent. Functions are global to a whole stylesheet, so a library may call
 * one its importer declares, and a module is judged against each tree an
 * entry point makes, through `wholeOf` in `src/roots.js`; a library no such
 * tree holds is left alone.
 */

const {expressionsOf} = require('../attributes')
const {answering, called} = require('../calls')
const {doubtful} = require('../conditions')
const {importsOf} = require('../import-graph')
const {documentary} = require('../literals')
const {surely, wholeOf} = require('../roots')
const {isValid, offsetOf, parseOf} = require('../syntax')
const {holding, named} = require('../tree')
const {metaOf, suppressed, defect} = require('../checks')
const {MODERN, XSLT, since} = require('../xsl-version')
const {logger} = require('../logger')
const path = require('path')

/**
 * Name of the check on a call to a function the call's stylesheet lacks.
 * @type {string}
 */
const CHECK = 'unimported-function-call'

/**
 * Names of the checks this linter owns.
 * @type {Array.<string>}
 */
const names = [CHECK]

/**
 * Defect metadata of the check.
 * @type {{severity: string, message: string}}
 */
const META = metaOf(CHECK)

/**
 * Every `xsl:function` a document holds, off the walk the run has already
 * taken.
 * @param {Document} xsl - Parsed stylesheet
 * @return {Array.<Element>} - The declarations, in document order
 */
const functionsOf = function(xsl) {
  return named(xsl).buckets.get(`${XSLT} function`) ?? []
}

/**
 * The calls the functions of a document answer to, each as its expanded name
 * and arity. A function carrying no plain `name` is named through its shadow
 * `_name`, which this linter does not read, so it may answer to any call and
 * is told by `null`.
 * @param {Document} xsl - Parsed stylesheet
 * @return {?Array.<string>} - The keys, or null where any call may be met
 */
const declaredIn = function(xsl) {
  const functions = functionsOf(xsl)
  let keys = null
  if (!functions.some((one) => !one.hasAttribute('name'))) {
    keys = functions.flatMap((one) => answering(one))
  }
  return keys
}

/**
 * What the functions of every whole tree surely compiling each module
 * declare, one set to a tree. A tree holding a function named through its
 * shadow `_name` may declare any, so it judges nothing.
 * @param {Array.<{file: string, xsl: Document}>} corpus - Parsed stylesheets
 * @param {Array.<{file: string, node: Element, to: string}>} imports - What
 *  `importsOf` reads
 * @param {Map.<string, ?Array.<string>>} declared - Each module's keys
 * @return {Map.<string, Array.<Set.<string>>>} - Each module's trees' keys
 */
const treesOf = function(corpus, imports, declared) {
  const documents = new Map(
    corpus.map(({file, xsl}) => [path.normalize(file), xsl]),
  )
  const pulls = new Map()
  for (const edge of imports) {
    pulls.set(edge.file, (pulls.get(edge.file) ?? []).concat([edge]))
  }
  const trees = new Map()
  for (const tree of wholeOf(corpus, imports)) {
    const keys = tree.map((one) => declared.get(one))
    if (keys.every((one) => one !== null)) {
      const known = new Set(keys.flat())
      for (const one of surely(tree[0], pulls, documents)) {
        trees.set(one, (trees.get(one) ?? []).concat([known]))
      }
    }
  }
  return trees
}

/**
 * The calls of one expression to a function the corpus declares and some tree
 * compiling the module lacks. An expression in top-level data, under a
 * `use-when` a processor may honour, or below 2.0, where an unknown function
 * fails only once a call to it is evaluated, is left alone.
 * @param {{node: Node, expression: string, pattern: boolean, version: string}}
 *  found - Record
 * @param {Set.<string>} every - What the corpus declares
 * @param {Array.<Set.<string>>} known - What each tree compiling it declares
 * @return {Array.<{found: object, at: number}>} - Where each one stands
 */
const unreached = function(found, every, known) {
  const element = holding(found.node)
  let missed = []
  if (found.expression.includes(':') && since(found.version, MODERN) &&
    isValid(found) && !documentary(element) && !doubtful(element)) {
    missed = called(found, parseOf(found))
      .filter(({key}) => every.has(key) && known.some((tree) => !tree.has(key)))
      .map(({node}) => ({found, at: offsetOf(found, node)}))
  }
  return missed
}

/**
 * Lint the corpus for a call to a function declared in a module the call's
 * stylesheet does not import or include.
 * @param {Array.<{file: string, content: string, xsl: Document}>} corpus -
 *  Parsed stylesheets
 * @param {Array.<string>} suppressions - Array of suppressed checks
 * @return {{name: string, severity: string, message: string, file: string,
 *  line: number, pos: number}[]} - Defects found
 */
const lintByFunction = function(corpus, suppressions = []) {
  logger.debug(`Function linting started`)
  let defects = []
  if (!suppressed(CHECK, suppressions)) {
    const declared = new Map(corpus.map(
      ({file, xsl}) => [path.normalize(file), declaredIn(xsl)],
    ))
    const every = new Set(
      Array.from(declared.values()).flatMap((one) => one ?? []),
    )
    const trees = treesOf(corpus, importsOf(corpus), declared)
    defects = corpus.flatMap((source) => {
      const known = trees.get(path.normalize(source.file)) ?? []
      return expressionsOf(source.xsl)
        .filter(() => known.length > 0)
        .flatMap((found) => unreached(found, every, known))
        .map(({found, at}) => defect(CHECK, META, source, found, at))
    })
  }
  logger.debug(`Found ${defects.length} function defects`)
  return defects
}

module.exports = {
  lintByFunction,
  names,
}
