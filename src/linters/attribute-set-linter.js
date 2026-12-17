/*
 * SPDX-FileCopyrightText: Copyright (c) 2025-2026 Max Trunnikov
 * SPDX-License-Identifier: MIT
 */

/*
 * `undefined-attribute-set`, a part of #208's name-resolution tier: a
 * `use-attribute-sets` naming no `xsl:attribute-set` (XTSE0710). Attribute
 * sets are global to the stylesheet whatever import precedence declares them,
 * so a module is judged against each whole tree an entry point makes, through
 * `wholeOf` in `src/roots.js`, and a library no such tree holds is left alone.
 */

const {attributeOf, expandedOf, nameOf, resolvable, saidOf} =
  require('../expressions')
const {importsOf} = require('../import-graph')
const {doubtful, surely, wholeOf} = require('../roots')
const {attributed, named} = require('../tree')
const {metaOf, suppressed} = require('../checks')
const {documentary} = require('../literals')
const {GAP} = require('../tokens')
const {MODERN, XSLT, since, versionOf} = require('../xsl-version')
const {logger} = require('../logger')
const path = require('path')

/**
 * Name of the check this linter owns.
 * @type {string}
 */
const CHECK = 'undefined-attribute-set'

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
 * The XSLT elements that take a `use-attribute-sets`.
 * @type {Array.<string>}
 */
const TAKING = ['element', 'copy', 'attribute-set']

/**
 * The words of a whitespace-separated list, none of them empty.
 * @param {string} list - The attribute's value
 * @return {Array.<string>} - Its words
 */
const wordsOf = function(list) {
  return list.split(new RegExp(GAP)).filter((word) => word !== '')
}

/**
 * Every element of a document that names attribute sets: the XSLT ones taking
 * `use-attribute-sets`, and a literal result element carrying
 * `xsl:use-attribute-sets`.
 * @param {Document} xsl - Parsed stylesheet
 * @return {Array.<Element>} - The elements, in document order
 */
const usersOf = function(xsl) {
  const buckets = named(xsl).buckets
  return TAKING.flatMap((local) => buckets.get(`${XSLT} ${local}`) ?? [])
    .concat(
      attributed(xsl)
        .filter(
          (node) => node.namespaceURI === XSLT &&
            node.localName === 'use-attribute-sets',
        )
        .map((node) => node.ownerElement),
    )
    .sort((one, two) => one.lineNumber - two.lineNumber)
}

/**
 * What an element says it uses, as written, in the spelling it is read in.
 * @param {Element} element - A user of attribute sets
 * @return {Array.<string>} - The names as written, none where the value is
 *  worked out at run time
 */
const usedBy = function(element) {
  let value = element.getAttributeNS(XSLT, 'use-attribute-sets')
  if (element.namespaceURI === XSLT) {
    value = attributeOf(element, 'use-attribute-sets')
  }
  return wordsOf(value)
}

/**
 * The attribute sets of every whole tree surely compiling each module, each
 * tree as the expanded names it declares. A tree holding an attribute set
 * whose name is worked out at run time may declare any, so it judges nothing.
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
    const sets = tree.flatMap(
      (one) => named(documents.get(one)).buckets.get(`${XSLT} attribute-set`) ??
        [],
    )
    if (!sets.some((one) => saidOf(one, 'name').length === 0)) {
      const known = new Set(sets.map((one) => nameOf(one, 'name')))
      for (const one of surely(tree[0], pulls, documents)) {
        trees.set(one, (trees.get(one) ?? []).concat([known]))
      }
    }
  }
  return trees
}

/**
 * Whether an element names an attribute set some tree surely compiling it
 * lacks, while every name it holds can be read off it statically. XSLT 1.0
 * defines no error for a name no attribute set declares, so an element
 * processed below 2.0 is passed over.
 * @param {Element} element - A user of attribute sets
 * @param {Array.<Set.<string>>} known - The attribute sets of each tree
 *  compiling it
 * @return {boolean} - True when some tree declares none of a name it uses
 */
const unmatched = function(element, known) {
  const used = usedBy(element)
  return used.length > 0 && since(versionOf(element), MODERN) &&
    !documentary(element) && !doubtful(element) &&
    used.every((word) => resolvable(element, word)) &&
    known.some(
      (tree) => used.some((word) => !tree.has(expandedOf(element, word))),
    )
}

/**
 * Lint the corpus for a `use-attribute-sets` naming an attribute set no module
 * of its stylesheet declares.
 * @param {Array.<{file: string, content: string, xsl: Document}>} corpus -
 *  Parsed stylesheets
 * @param {Array.<string>} suppressions - Array of suppressed checks
 * @return {{name: string, severity: string, message: string, file: string,
 *  line: number, pos: number}[]} - Defects found
 */
const lintByAttributeSet = function(corpus, suppressions = []) {
  logger.debug(`Attribute set linting started`)
  let defects = []
  if (!suppressed(CHECK, suppressions)) {
    const trees = treesOf(corpus, importsOf(corpus))
    defects = corpus.flatMap(({file, xsl}) => {
      const known = trees.get(path.normalize(file)) ?? []
      return usersOf(xsl)
        .filter((element) => unmatched(element, known))
        .map((element) => ({
          name: CHECK,
          severity: META.severity,
          message: META.message,
          file: file,
          line: element.lineNumber,
          pos: element.columnNumber,
        }))
    })
  }
  logger.debug(`Found ${defects.length} attribute set defects`)
  return defects
}

module.exports = {
  lintByAttributeSet,
  names,
}
