/*
 * SPDX-FileCopyrightText: Copyright (c) 2025-2026 Max Trunnikov
 * SPDX-License-Identifier: MIT
 */

/*
 * A check of #208's name-resolution tier: `undefined-named-template`, an
 * `xsl:call-template` naming a template its stylesheet does not declare
 * (XTSE0650). A library calls templates its importer declares as readily as
 * it reads its importer's globals, so a module is judged against each tree an
 * entry point makes, through `wholeOf` in `src/roots.js`, and a library no
 * such tree holds is left alone.
 */

const {attributeOf, nameOf, resolvable, saidOf} = require('../expressions')
const {importsOf} = require('../import-graph')
const {wholeOf} = require('../roots')
const {named} = require('../tree')
const {metaOf, suppressed} = require('../checks')
const {conditional} = require('../conditions')
const {documentary} = require('../literals')
const {XSLT} = require('../xsl-version')
const {logger} = require('../logger')
const path = require('path')

/**
 * Name of the check this linter owns.
 * @type {string}
 */
const CHECK = 'undefined-named-template'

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
 * Every XSLT element of one local name a document holds, off the walk the run
 * has already taken.
 * @param {Document} xsl - Parsed stylesheet
 * @param {string} local - The local name
 * @return {Array.<Element>} - The elements, in document order
 */
const elementsOf = function(xsl, local) {
  return named(xsl).buckets.get(`${XSLT} ${local}`) ?? []
}

/**
 * Whether the name an element carries is worked out at run time: a shadow
 * naming nothing static, which may be any name at all.
 * @param {Element} element - An `xsl:template` or `xsl:call-template`
 * @return {boolean} - True when no name can be read off it
 */
const vague = function(element) {
  return element.hasAttribute('_name') && saidOf(element, 'name').length === 0
}

/**
 * The modules of a tree a processor surely compiles: its entry, and each
 * module it pulls in along a way where no `xsl:import`, `xsl:include` or
 * module root carries a `use-when` a processor may honour.
 * @param {string} entry - The entry point of the tree
 * @param {Map.<string, Array.<{node: Element, to: string}>>} pulls - What each
 *  module pulls in that the corpus holds
 * @param {Map.<string, Document>} documents - Each module by path
 * @return {Set.<string>} - The modules surely compiled
 */
const surely = function(entry, pulls, documents) {
  const sure = new Set([entry])
  const queue = [entry]
  while (queue.length > 0) {
    const one = queue.shift()
    if (!conditional(documents.get(one).documentElement)) {
      for (const {node, to} of pulls.get(one) ?? []) {
        if (!sure.has(to) && !conditional(node)) {
          sure.add(to)
          queue.push(to)
        }
      }
    }
  }
  return sure
}

/**
 * The named templates of every whole tree surely compiling each module, each
 * tree as the set of expanded names it declares. A tree holding a template
 * whose name is worked out at run time may declare any name, so it judges
 * nothing.
 * @param {Array.<{file: string, xsl: Document}>} corpus - Parsed stylesheets
 * @param {Array.<{file: string, node: Element, to: string}>} imports - What
 *  `importsOf` reads
 * @return {Map.<string, Array.<Set.<string>>>} - Each module's trees' names
 */
const treesOf = function(corpus, imports) {
  const documents = new Map(
    corpus.map(({file, xsl}) => [path.normalize(file), xsl]),
  )
  const pulls = new Map()
  for (const edge of imports) {
    pulls.set(edge.file, (pulls.get(edge.file) ?? []).concat([edge]))
  }
  const trees = new Map()
  for (const tree of wholeOf(corpus, imports)) {
    const templates = tree.flatMap(
      (one) => elementsOf(documents.get(one), 'template'),
    )
    if (!templates.some(vague)) {
      const known = new Set(templates.map((one) => nameOf(one, 'name')))
      for (const one of surely(tree[0], pulls, documents)) {
        trees.set(one, (trees.get(one) ?? []).concat([known]))
      }
    }
  }
  return trees
}

/**
 * Whether a processor may leave the call out: it, or an element holding it up
 * to its module's root, carries a `use-when` a processor may honour.
 * @param {Element} call - An `xsl:call-template`
 * @return {boolean} - True when whether it is compiled is not ours to say
 */
const doubtful = function(call) {
  let node = call
  let doubt = false
  while (node?.nodeType === 1 && !doubt) {
    doubt = conditional(node)
    node = node.parentNode
  }
  return doubt
}

/**
 * Whether a call names a template some tree surely compiling it lacks. A call
 * inside top-level data is never compiled, a name worked out at run time is
 * none to look for, and neither is one spelled with a prefix bound nowhere,
 * which is XTSE0280.
 * @param {Element} call - An `xsl:call-template`
 * @param {Array.<Set.<string>>} known - The names of each tree compiling it
 * @return {boolean} - True when some tree declares no template of its name
 */
const unmatched = function(call, known) {
  const name = nameOf(call, 'name')
  return name !== '' && resolvable(call, attributeOf(call, 'name')) &&
    !documentary(call) && !doubtful(call) &&
    known.some((tree) => !tree.has(name))
}

/**
 * Lint the corpus for an `xsl:call-template` naming a template its
 * stylesheet does not declare.
 * @param {Array.<{file: string, content: string, xsl: Document}>} corpus -
 *  Parsed stylesheets
 * @param {Array.<string>} suppressions - Array of suppressed checks
 * @return {{name: string, severity: string, message: string, file: string,
 *  line: number, pos: number}[]} - Defects found
 */
const lintByTemplate = function(corpus, suppressions = []) {
  logger.debug(`Template linting started`)
  let defects = []
  if (!suppressed(CHECK, suppressions)) {
    const trees = treesOf(corpus, importsOf(corpus))
    defects = corpus.flatMap(({file, xsl}) => {
      const known = trees.get(path.normalize(file)) ?? []
      return elementsOf(xsl, 'call-template')
        .filter((call) => unmatched(call, known))
        .map((call) => ({
          name: CHECK,
          severity: META.severity,
          message: META.message,
          file: file,
          line: call.lineNumber,
          pos: call.columnNumber,
        }))
    })
  }
  logger.debug(`Found ${defects.length} template defects`)
  return defects
}

module.exports = {
  lintByTemplate,
  names,
}
