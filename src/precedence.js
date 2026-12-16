/*
 * SPDX-FileCopyrightText: Copyright (c) 2025-2026 Max Trunnikov
 * SPDX-License-Identifier: MIT
 */

/*
 * The import precedence of a whole stylesheet: its levels from the lowest
 * precedence up, each with the bindings, named templates and functions it
 * declares. Three linters ask which declaration wins, and a linter requires
 * no other, so the walk stands in the core (#1319, #208).
 */

const {nameOf} = require('./expressions')
const {conditional} = require('./conditions')
const {XSLT} = require('./xsl-version')
const path = require('path')

/**
 * The XSLT elements binding a name, by local name.
 * @type {Array.<string>}
 */
const BINDINGS = ['variable', 'param']

/**
 * The XSLT elements a stylesheet module is rooted at, whose children are its
 * top level.
 * @type {Array.<string>}
 */
const ROOTS = ['stylesheet', 'transform', 'package']

/**
 * The XSLT elements pulling in another module.
 * @type {Array.<string>}
 */
const PULLS = ['import', 'include']

/**
 * Whether the node is an XSLT element of one of the local names.
 * @param {?Node} node - The node to weigh
 * @param {Array.<string>} locals - The local names
 * @return {boolean} - True when it is one of them
 */
const xslt = function(node, locals) {
  return node?.nodeType === 1 && node.namespaceURI === XSLT &&
    locals.includes(node.localName)
}

/**
 * What a corpus is read from: each module by path, the module each pull
 * names, and the levels read so far.
 * @param {Array.<{file: string, xsl: Document}>} corpus - Parsed stylesheets
 * @param {Array.<{node: Element, to: string}>} imports - What `importsOf`
 *  reads
 * @return {{documents: Map.<string, Document>, targets: Map.<Element, string>,
 *  levels: Map.<string, object>}} - The corpus, held
 */
const heldOf = function(corpus, imports) {
  return {
    documents: new Map(
      corpus.map(({file, xsl}) => [path.normalize(file), xsl]),
    ),
    targets: new Map(imports.map(({node, to}) => [node, to])),
    levels: new Map(),
  }
}

/**
 * What a stylesheet level declares of its globals, in declaration order: a
 * module's top-level bindings and imports, an included module's standing
 * where its `xsl:include` does, each with the includes it came through, and
 * none of a simplified stylesheet's. Each is sure where no `use-when` on its
 * way may drop it; a cycle is `circular-import`'s, so it is not walked again.
 * @param {string} file - The module to read
 * @param {boolean} sure - Whether a processor surely compiles the module
 * @param {Array.<string>} chain - The modules being read, the module last
 * @param {{documents: Map.<string, Document>, targets: Map.<Element, string>}}
 *  held - Each module by path, and the module each pull names
 * @return {Array.<{element: Element, sure: boolean, path: Array.<Element>}>}
 *  - The declarations, each path running from the outermost include
 */
const declaredIn = function(file, sure, chain, held) {
  const root = held.documents.get(file).documentElement
  const own = sure && !conditional(root)
  return Array.from(root.childNodes)
    .filter((child) => xslt(root, ROOTS) && xslt(child, BINDINGS.concat(PULLS, ['template', 'function'])))
    .flatMap((child) => {
      const kept = own && !conditional(child)
      const to = held.targets.get(child)
      let declared = [{element: child, sure: kept, path: []}]
      if (xslt(child, ['include']) && chain.includes(to)) {
        declared = []
      } else if (xslt(child, ['include'])) {
        declared = declaredIn(to, kept, chain.concat([to]), held)
          .map((one) => ({...one, path: [child].concat(one.path)}))
      }
      return declared
    })
}

/**
 * A stylesheet level by the module rooting it, read once: its bindings in
 * declaration order, each with its expanded name, its named templates, its
 * functions, and its imports.
 * @param {string} file - The module rooting the level
 * @param {{documents: Map.<string, Document>, targets: Map.<Element, string>,
 *  levels: Map.<string, object>}} held - The corpus, and the levels read
 * @return {{bindings: Array.<{element: Element, sure: boolean, name: string,
 *  path: Array.<Element>}>, templates: Array.<object>,
 *  functions: Array.<object>, imports: Array.<object>}} - The level
 */
const levelOf = function(file, held) {
  if (!held.levels.has(file)) {
    const declared = declaredIn(file, true, [file], held)
    held.levels.set(file, {
      bindings: declared
        .filter(({element}) => xslt(element, BINDINGS))
        .map((one) => ({...one, name: nameOf(one.element, 'name')})),
      templates: declared
        .filter(({element}) => xslt(element, ['template']))
        .map((one) => ({...one, name: nameOf(one.element, 'name')}))
        .filter(({name}) => name !== ''),
      functions: declared
        .filter(({element}) => xslt(element, ['function']))
        .map((one) => ({...one, name: nameOf(one.element, 'name')}))
        .filter(({name}) => name !== ''),
      imports: declared.filter(({element}) => xslt(element, ['import'])),
    })
  }
  return held.levels.get(file)
}

/**
 * The levels of an import tree from the lowest import precedence up, which is
 * a post-order walk: each level after the ones it imports, in the order it
 * imports them. A level is sure where every import on its way is; a module
 * the walk is inside already is not imported again.
 * @param {string} file - The module rooting the level
 * @param {boolean} sure - Whether a processor surely compiles the level
 * @param {Array.<string>} chain - The modules imported on the way, it last
 * @param {object} held - The corpus, and the levels read, as `levelOf` takes
 * @return {Array.<{level: object, sure: boolean}>} - The levels, lowest first
 */
const rankedOf = function(file, sure, chain, held) {
  const level = levelOf(file, held)
  return level.imports
    .map(({element, sure: kept}) => ({to: held.targets.get(element), kept}))
    .filter(({to}) => !chain.includes(to))
    .flatMap(({to, kept}) =>
      rankedOf(to, sure && kept, chain.concat([to]), held))
    .concat([{level: level, sure: sure}])
}

module.exports = {
  BINDINGS,
  ROOTS,
  heldOf,
  rankedOf,
  xslt,
}
