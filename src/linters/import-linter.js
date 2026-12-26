/*
 * SPDX-FileCopyrightText: Copyright (c) 2025-2026 Max Trunnikov
 * SPDX-License-Identifier: MIT
 */

const path = require('path')
const {metaOf, suppressed} = require('../checks')
const {conditional} = require('../conditions')
const {excision} = require('../fixes')
const {importsOf, graphOf} = require('../import-graph')
const {logger} = require('../logger')
const {GAP, WHITESPACE} = require('../tokens')

/**
 * Name of the cycle check.
 * @type {string}
 */
const CIRCULAR = 'circular-import'

/**
 * Name of the duplicate-import check.
 * @type {string}
 */
const REDUNDANT = 'redundant-import'

/**
 * Name of the check for an href naming no file.
 * @type {string}
 */
const BROKEN = 'broken-href'

/**
 * The namespace XML binds its own `xml:` prefix to.
 * @type {string}
 */
const XML = 'http://www.w3.org/XML/1998/namespace'

/**
 * An href holding a gap beside some other character. No URI reference holds
 * one, so xsltproc and Saxon 12 refuse it while Saxon 9.1 escapes it, and the
 * check answers to the strictest (#1544). One of gaps alone is empty to
 * `missing-or-empty-href`.
 * @type {RegExp}
 */
const SPACED = new RegExp(`^(?=.*[^${WHITESPACE}])(?=.*${GAP})`, 's')

/**
 * A character past the gaps that no URI reference holds anywhere and no
 * processor escapes: any other space or control, or an ASCII delimiter RFC
 * 3986 leaves out, the brackets an IPv6 host holds aside. xsltproc, Saxon 9.1
 * and Saxon 12 all refuse it, where both Saxons load others past ASCII, such
 * as `é` (#1545).
 * @type {RegExp}
 */
const STRAY = new RegExp(`(?![${WHITESPACE}])[\\p{Z}\\p{Cc}"<>^\`{|}]`, 'u')

/**
 * Metadata of the three checks, keyed by name.
 * @type {{[check: string]: {severity: string, message: string}}}
 */
const META = {
  [CIRCULAR]: metaOf(CIRCULAR),
  [REDUNDANT]: metaOf(REDUNDANT),
  [BROKEN]: metaOf(BROKEN),
}

/**
 * Names of the checks this linter owns.
 * @type {Array.<string>}
 */
const names = [CIRCULAR, REDUNDANT, BROKEN]

/**
 * A defect of one of the import checks.
 * @param {string} check - Check name
 * @param {string} file - File the import sits in
 * @param {Element} node - The `xsl:import`/`xsl:include` element
 * @return {object} - Defect
 */
const defect = function(check, file, node) {
  return {
    name: check,
    severity: META[check].severity,
    message: META[check].message,
    file: file,
    line: node.lineNumber,
    pos: node.columnNumber,
  }
}

/**
 * Every source as its caller handed it, keyed by the path `importsOf`
 * normalizes its file to, so a defect names a file `lint` holds directives for
 * (#1115).
 * @param {Array.<{file: string}>} corpus - Parsed stylesheets
 * @return {Map.<string, {file: string}>} - Sources by normalized path
 */
const spelled = function(corpus) {
  return new Map(corpus.map((source) => [path.normalize(source.file), source]))
}

/**
 * Add one file to the list another is indexed against.
 * @param {Map.<string, Array.<string>>} sides - Files by file
 * @param {string} key - File the list belongs to
 * @param {string} file - File to add to it
 */
const join = function(sides, key, file) {
  if (!sides.has(key)) {
    sides.set(key, [])
  }
  sides.get(key).push(file)
}

/**
 * Every import edge by the file it leaves, and again by the file it enters. The
 * second index is the graph reversed, which is what the component pass below
 * walks.
 * @param {Array.<{from: string, to: string}>} edges - The import edges
 * @return {{ahead: Map.<string, Array.<string>>,
 *  back: Map.<string, Array.<string>>}} - The graph both ways round
 */
const linked = function(edges) {
  const ahead = new Map()
  const back = new Map()
  for (const edge of edges) {
    join(ahead, edge.from, edge.to)
    join(back, edge.to, edge.from)
  }
  return {ahead, back}
}

/**
 * The files in the order a depth-first walk of the imports finishes them, every
 * file standing after each one it reaches. Iterative rather than recursive,
 * because the depth is the length of an import chain and a corpus decides that,
 * not this file (#758). Starting from the files that import something reaches
 * them all, a file only ever imported being finished by its importer's walk.
 * @param {Map.<string, Array.<string>>} ahead - Targets by importing file
 * @return {Array.<string>} - The files, in finishing order
 */
const finished = function(ahead) {
  const order = []
  const seen = new Set()
  for (const start of ahead.keys()) {
    if (!seen.has(start)) {
      seen.add(start)
      const work = [{file: start, at: 0}]
      while (work.length > 0) {
        const frame = work[work.length - 1]
        const targets = ahead.get(frame.file) || []
        if (frame.at === targets.length) {
          order.push(frame.file)
          work.pop()
        } else {
          const target = targets[frame.at]
          frame.at++
          if (!seen.has(target)) {
            seen.add(target)
            work.push({file: target, at: 0})
          }
        }
      }
    }
  }
  return order
}

/**
 * Which strongly connected component each file falls in — Kosaraju's second
 * walk, over the reversed graph, taking the files in the order the first walk
 * finished them, latest first. Two files land in one component exactly when
 * each reaches the other.
 * @param {Map.<string, Array.<string>>} back - Importing files by target
 * @param {Array.<string>} order - The files in finishing order
 * @return {Map.<string, number>} - Component number by file
 */
const grouped = function(back, order) {
  const groups = new Map()
  let group = 0
  for (let at = order.length - 1; at >= 0; at--) {
    if (!groups.has(order[at])) {
      groups.set(order[at], group)
      const work = [order[at]]
      while (work.length > 0) {
        const current = work.pop()
        for (const source of back.get(current) || []) {
          if (!groups.has(source)) {
            groups.set(source, group)
            work.push(source)
          }
        }
      }
      group++
    }
  }
  return groups
}

/**
 * Defects for `circular-import` — each import/include edge whose two ends fall
 * in one strongly connected component, so the stylesheet is part of a cycle (or
 * imports itself). The graph is asked once rather than every edge in turn, a
 * walk per edge costing the square of an import chain and converging on the 4.0
 * a quadratic predicts where one pass reads the 2.0 of the edges (#769).
 * @param {Array.<{file: string, content: string, xsl: Document}>} corpus -
 *  Parsed stylesheets
 * @return {Array.<object>} - Defects found
 */
const byCircularity = function(corpus) {
  const edges = graphOf(corpus)
  const {ahead, back} = linked(edges)
  const groups = grouped(back, finished(ahead))
  const files = spelled(corpus)
  return edges
    .filter((edge) => groups.get(edge.from) === groups.get(edge.to))
    .map((edge) => defect(CIRCULAR, files.get(edge.from).file, edge.node))
}

/**
 * The `file|target` keys of every module one stylesheet reaches both ways — by
 * `xsl:import` and also by `xsl:include`. The two differ in import precedence:
 * an included module's definitions stand at the level of the including
 * stylesheet's own, an imported module's below them, so deleting either moves
 * definitions between levels, which the author decides and not a fix (#597).
 * @param {Array.<{file: string, node: Element, to: string}>} imports - Imports
 * @return {Set.<string>} - Keys of the modules reached both ways
 */
const crossed = function(imports) {
  const mechanisms = new Map()
  for (const {file, node, to} of imports) {
    const key = `${file}|${to}`
    mechanisms.set(key, (mechanisms.get(key) || new Set()).add(node.localName))
  }
  return new Set(
    Array.from(mechanisms.keys()).filter((key) => mechanisms.get(key).size > 1),
  )
}

/**
 * Defects for `redundant-import` — every `xsl:import`/`xsl:include` of one
 * resolved target but the last, that last reference being the one fixing the
 * module's import precedence (#667). Each carries a suggested fix deleting the
 * duplicate, withheld where both mechanisms reach the module or `excision` can
 * place no span; the span is read from the source, never rebuilt (#793).
 * @param {Array.<{file: string, content: string, xsl: Document}>} corpus -
 *  Parsed stylesheets
 * @return {Array.<object>} - Defects found
 */
const byRedundancy = function(corpus) {
  const imports = importsOf(corpus)
  const mixed = crossed(imports)
  const files = spelled(corpus)
  const last = new Map()
  imports.forEach(({file, to}, at) => last.set(`${file}|${to}`, at))
  const defects = []
  imports.forEach(({file, content, node, to}, at) => {
    const key = `${file}|${to}`
    if (last.get(key) !== at) {
      const report = defect(REDUNDANT, files.get(file).file, node)
      const cut = excision(node, content)
      if (mixed.has(key) || !cut) {
        defects.push(report)
      } else {
        defects.push({...report, fix: cut})
      }
    }
  })
  return defects
}

/**
 * Whether no element from the import up to the root answers the test.
 * @param {Element} node - The `xsl:import`/`xsl:include` element
 * @param {function(Element): boolean} test - What an element must not hold
 * @return {boolean} - True when none holds it
 */
const unmarked = function(node, test) {
  let element = node
  let answer = true
  while (answer && element.nodeType === 1) {
    answer = !test(element)
    element = element.parentNode
  }
  return answer
}

/**
 * Whether the href of an import resolves against its own file and is sure to
 * be loaded: no `xml:base` on it or above it moves where it points, and no
 * `use-when` there may drop it, a module one processor never reads being one
 * it need not find (#209).
 * @param {Element} node - The `xsl:import`/`xsl:include` element
 * @return {boolean} - True when a missing module is a fault
 */
const settled = function(node) {
  return unmarked(node, (element) => element.hasAttributeNS(XML, 'base') ||
    conditional(element))
}

/**
 * Whether a character no URI holds in the href of an import is a fault: no
 * `use-when` on it or above it may drop it, while an `xml:base` moves where the
 * href points and leaves it no URI all the same (#1544, #1545).
 * @param {Element} node - The `xsl:import`/`xsl:include` element
 * @return {boolean} - True when every processor reads the href
 */
const read = function(node) {
  return unmarked(node, conditional)
}

/**
 * Defects for `broken-href` — every `xsl:import`/`xsl:include` whose href the
 * caller found no file behind, or which holds a character no URI holds (#1544,
 * #1545). The disk is read before `lint`, by its caller, so a run reading none
 * reports only those (#209). A defect names the file as the caller spelled it,
 * never as `importsOf` normalized it.
 * @param {Array.<{file: string, xsl: Document, absent: Set}>} corpus -
 *  Parsed stylesheets, each with the hrefs no file stands behind
 * @return {Array.<object>} - Defects found
 */
const byAbsence = function(corpus) {
  const sources = spelled(corpus)
  return importsOf(corpus)
    .filter(({file, href, node}) =>
      sources.get(file).absent?.has(href) && settled(node) ||
      (SPACED.test(href) || STRAY.test(href)) && read(node))
    .map(({file, node}) => defect(BROKEN, sources.get(file).file, node))
}

/**
 * Lint the corpus for import-graph defects: `xsl:import`/`xsl:include` cycles
 * (`circular-import`, an error), the same module imported more than once in
 * one stylesheet (`redundant-import`, a warning), and a module no file stands
 * for (`broken-href`, an error). All three resolve hrefs against the importing
 * file's directory (`src/import-graph.js`).
 * @param {Array.<{file: string, content: string, xsl: Document}>} corpus -
 *  Parsed stylesheets
 * @param {Array.<string>} suppressions - Array of suppressed checks
 * @return {{name: string, severity: string, message: string, file: string,
 *  line: number, pos: number}[]} - Defects found
 */
const lintByImports = function(corpus, suppressions = []) {
  logger.debug(`Import linting started`)
  let defects = []
  if (!suppressed(CIRCULAR, suppressions)) {
    defects = defects.concat(byCircularity(corpus))
  }
  if (!suppressed(REDUNDANT, suppressions)) {
    defects = defects.concat(byRedundancy(corpus))
  }
  if (!suppressed(BROKEN, suppressions)) {
    defects = defects.concat(byAbsence(corpus))
  }
  logger.debug(`Found ${defects.length} import defects`)
  return defects
}

module.exports = {
  lintByImports,
  names,
}
