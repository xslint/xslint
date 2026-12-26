/*
 * SPDX-FileCopyrightText: Copyright (c) 2025-2026 Max Trunnikov
 * SPDX-License-Identifier: MIT
 */

const fs = require('fs')
const path = require('path')
const {attributeOf, staticOf} = require('./expressions')
const {
  DOCUMENT, declaredEntities, inlined, substituted,
} = require('./helpers')
const {parsedOf} = require('./source')
const {GAP, WHITESPACE} = require('./tokens')

/**
 * The XSLT namespace, whose `import`/`include` elements pull in other modules.
 * @type {string}
 */
const XSLT = 'http://www.w3.org/1999/XSL/Transform'

/**
 * A DITA-OT plugin URI, `plugin:<id>:<path>`, which the build's catalog maps
 * onto the directory of the plugin declaring that id (#1004).
 * @type {RegExp}
 */
const PLUGIN = /^plugin:([^:]+):(.+)$/

/**
 * What ends the name of a module DITA-OT generates another from at install
 * time, the generated one taking the name without it (#1299).
 * @type {string}
 */
const TEMPLATE = '_template'

/**
 * The path an href names: itself where it is absolute, since a processor reads
 * it from the filesystem root, or else the one standing in the importer's
 * own directory.
 * @param {string} file - The importing file's path
 * @param {string} href - The `@href` of an `xsl:import`/`xsl:include`
 * @return {string} - The path, not yet normalized
 */
const located = function(file, href) {
  let named = href
  if (!path.isAbsolute(href)) {
    named = path.join(path.dirname(file), href)
  }
  return named
}

/**
 * The corpus file an href resolves to, relative to the importing file's own
 * directory and normalized. A plugin URI names the corpus file standing at its
 * path under a directory of the plugin's id, that being where DITA-OT keeps a
 * plugin, or else the `_template` one DITA-OT generates it from at install
 * time (#1299); one naming neither stays a path nothing in the corpus holds.
 * @param {string} file - The importing file's path
 * @param {string} href - The `@href` of an `xsl:import`/`xsl:include`
 * @param {Array.<string>} files - Normalized paths of the corpus files
 * @return {string} - The resolved, normalized target path
 */
const target = function(file, href, files) {
  const plugged = PLUGIN.exec(href)
  let resolved = path.normalize(located(file, href))
  if (plugged) {
    const tail = path.parse(path.normalize(path.join(plugged[1], plugged[2])))
    resolved = [tail.base, `${tail.name}${TEMPLATE}${tail.ext}`]
      .map((base) => path.join(tail.dir, base))
      .flatMap((one) => files.filter(
        (held) => held === one || held.endsWith(`${path.sep}${one}`),
      ))[0] ?? resolved
  }
  return resolved
}

/**
 * The module a reference names, or empty where it names none here. `href` is
 * an attribute of an XSLT element, so `_href` spells it as readily and holds
 * an attribute value template: a plain value is its own and a braced literal
 * is what it quotes, while a value a processor works out at run time names
 * nothing this walk can resolve (#851).
 * @param {Element} element - An `xsl:import` or `xsl:include`
 * @return {string} - The href it names, or empty
 */
const referenced = function(element) {
  return attributeOf(element, 'href')
}

/**
 * Every `xsl:import`/`xsl:include` in the corpus, each with its declaring
 * file, declaring element, and the path its href resolves to. No file is
 * read. A reference naming no module yields no import, joining an absent
 * href onto a directory having taken the run's report down (#668, #597); each
 * carries its href and the raw text a fix reads its span from (#793, #209).
 * @param {Array.<{file: string, content: string, xsl: Document}>} corpus -
 *  Parsed stylesheets
 * @return {Array.<{file: string, content: string, node: Element,
 *  href: string, to: string}>} - The imports
 */
const importsOf = function(corpus) {
  const files = corpus.map(({file}) => path.normalize(file))
  return corpus.flatMap(({file, content, xsl}) =>
    Array.from(xsl.getElementsByTagName('*'))
      .filter(
        (element) =>
          element.namespaceURI === XSLT &&
          (element.localName === 'import' || element.localName === 'include'),
      )
      .map((node) => ({node: node, href: referenced(node)}))
      .filter(({href}) => href !== '')
      .map(({node, href}) => ({
        file: path.normalize(file),
        content: content,
        node: node,
        href: href,
        to: target(file, href, files),
      })))
}

/**
 * The import/include dependency edges among the corpus stylesheets — every
 * import whose target resolves to a file in the corpus, carrying the declaring
 * element so a defect can point at it. An href that resolves outside the
 * corpus is external and yields no edge, so a stylesheet that imports a library
 * it was not handed alongside is never mistaken for a dependency.
 * @param {Array.<{file: string, xsl: Document}>} corpus - Parsed stylesheets
 * @return {Array.<{from: string, to: string, node: Element}>} - The edges
 */
const graphOf = function(corpus) {
  const files = new Set(corpus.map(({file}) => path.normalize(file)))
  return importsOf(corpus)
    .filter((edge) => files.has(edge.to))
    .map((edge) => ({from: edge.file, to: edge.to, node: edge.node}))
}

/**
 * The templates a build runs another module in place of: each `_template`
 * module standing beside the one DITA-OT generates from it, under the
 * directory of a plugin some `plugin:` href names (#1299). Ant runs the
 * generated module and imports name it, so the template is never entered.
 * @param {Array.<{file: string}>} corpus - The stylesheets
 * @param {Array.<{href: string}>} imports - What `importsOf` answers of them
 * @return {Set.<string>} - The normalized paths of the templates
 */
const superseded = function(corpus, imports) {
  const files = new Set(corpus.map(({file}) => path.normalize(file)))
  const plugins = new Set(
    imports
      .map(({href}) => PLUGIN.exec(href))
      .filter((plugged) => plugged !== null)
      .map((plugged) => plugged[1]),
  )
  return new Set(Array.from(files).filter((file) => {
    const {dir, name, ext} = path.parse(file)
    return name.endsWith(TEMPLATE) &&
      files.has(path.join(dir, `${name.slice(0, -TEMPLATE.length)}${ext}`)) &&
      dir.split(path.sep).some((part) => plugins.has(part))
  }))
}

/**
 * Every file reachable from some of them along the import graph, themselves
 * included, walking each edge once however many walks would have crossed it.
 * `graphOf` yields an edge only where the target is in the corpus, so a library
 * nobody handed us settles nothing either way, which is the guardrail #468 asks
 * for: a subset lint stays quiet rather than inventing an answer.
 * @param {Set.<string>} files - Where the walk starts
 * @param {Map.<string, Array.<string>>} links - Each file's neighbours
 * @return {Set.<string>} - Files reachable from any of them
 */
const reaching = function(files, links) {
  const seen = new Set(files)
  const queue = Array.from(files)
  for (let at = 0; at < queue.length; at++) {
    (links.get(queue[at]) ?? [])
      .filter((one) => !seen.has(one))
      .forEach((one) => {
        seen.add(one)
        queue.push(one)
      })
  }
  return seen
}

/**
 * The import graph as each file's neighbours, read in one direction.
 * @param {Array.<{from: string, to: string}>} edges - The import graph
 * @param {string} side - Which end an edge is read from, `from` or `to`
 * @param {string} other - Which end it leads to
 * @return {Map.<string, Array.<string>>} - Neighbours by file
 */
const linked = function(edges, side, other) {
  const links = new Map(edges.map((edge) => [edge[side], []]))
  for (const edge of edges) {
    links.get(edge[side]).push(edge[other])
  }
  return links
}

/**
 * An `href` or `_href` attribute, capturing the underscore a shadow carries
 * and the value either quote holds.
 * @type {RegExp}
 */
const HREF = new RegExp(
  [
    `(?<![\\w:.-])(_?)href${GAP}*=${GAP}*`,
    `(?:"([^"]*)"|'([^']*)')`,
  ].join(''), 'g')

/**
 * An href this run can resolve alone: no scheme, no leading slash, and none
 * of the characters a URI escapes or a catalog or processor reads its own way.
 * @type {RegExp}
 */
const RELATIVE = new RegExp(
  `^(?![A-Za-z][A-Za-z0-9+.-]*:)[^/?#%\\\\${WHITESPACE}][^?#%\\\\${WHITESPACE}]*$`,
)

/**
 * The relative hrefs a stylesheet writes that no file stands behind, read
 * relative to it, by the value it parses to, or the literal a shadow quotes,
 * so `gone&#46;xsl` names `gone.xsl` (#1545) and `&lost;` what it and its
 * subsets declare it as, as far as `DOCUMENT` lets its hrefs grow (#1554). A
 * URL, an absolute path and a `plugin:` URI are a catalog's to resolve (#209).
 * @param {string} file - Path of the stylesheet
 * @param {string} str - XML source
 * @param {Map.<string, string>} subsets - System literals to the text they name
 * @return {Set.<string>} - The hrefs naming no file
 */
const absentOf = function(file, str, subsets) {
  const entities = declaredEntities(inlined(str, subsets))
  let left = DOCUMENT
  return new Set(
    [...str.matchAll(HREF)]
      .flatMap((match) => {
        const {value, grown} =
          substituted(match[2] ?? match[3], entities, left)
        left -= grown
        return parsedOf(value).map((parsed) => {
          let href = parsed
          if (match[1]) {
            href = staticOf(parsed)
          }
          return href
        })
      })
      .filter((href) => RELATIVE.test(href))
      .filter((href) => {
        const whole = path.resolve(path.dirname(file), href)
        return !fs.existsSync(whole) || !fs.statSync(whole).isFile()
      }),
  )
}

module.exports = {
  absentOf,
  reaching,
  linked,
  importsOf,
  graphOf,
  superseded,
}
