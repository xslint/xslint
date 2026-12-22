/*
 * SPDX-FileCopyrightText: Copyright (c) 2025-2026 Max Trunnikov
 * SPDX-License-Identifier: MIT
 */

/*
 * The import precedence of a whole stylesheet: its levels from the lowest
 * precedence up, each with the bindings, named templates and functions it
 * declares, and where a level repeats one of them. Three linters ask which
 * declaration wins, and a linter requires no other, so the walk stands in the
 * core (#1319, #208).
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

/**
 * The include that pulls a module into a level a second time. The two paths
 * one of its declarations came in by share a tail, the includes inside the
 * module pulled in again, and the last include of the second path in front of
 * that tail is the one.
 * @param {Array.<Element>} first - The includes it came through first
 * @param {Array.<Element>} again - The includes it came through again
 * @return {Element} - The include pulling the module in again
 */
const pulled = function(first, again) {
  let depth = 1
  while (first.at(-depth) === again.at(-depth)) {
    depth++
  }
  return again.at(-depth)
}

/**
 * Whether `redundant-import` reports the include: a later `xsl:include` of
 * its own module, surely compiled, pulls the same module in again. An import
 * stands at another precedence, so it repeats nothing here.
 * @param {Element} include - An include a declaration came in by
 * @param {Map.<Element, string>} targets - The module each pull names
 * @return {boolean} - True when a later include repeats it
 */
const redundant = function(include, targets) {
  let sibling = include.nextSibling
  let found = false
  while (sibling !== null && !found) {
    found = xslt(sibling, ['include']) && !conditional(sibling) &&
      targets.get(sibling) === targets.get(include)
    sibling = sibling.nextSibling
  }
  return found
}

/**
 * The repeats among a level's declarations. One a redundant include brings
 * in is reported at that include, where `redundant-import` asks the same, and
 * is otherwise judged as gone with it. Of the rest, one whose key a
 * declaration in front of it holds is reported where it stands, and one met a
 * second time at the include pulling its module in again (#1061).
 * @param {Array.<{element: Element, key: string, path: Array.<Element>}>}
 *  declared - A level's, surely compiled, in declaration order
 * @param {Map.<Element, string>} targets - The module each pull names
 * @return {Array.<{element: Element, one: object, before: Array.<object>,
 *  wording: string}>} - Where each is reported, the declaration, the ones it
 *  repeats (itself where its module comes in again), `included` at an include
 */
const repeatsOf = function(declared, targets) {
  const earlier = new Map()
  const kept = declared.map((one) => ({
    ...one, spare: one.path.filter((include) => redundant(include, targets)),
  }))
  return kept
    .flatMap((one) => one.spare.map((include) => ({
      element: include, one: one, before: [one], wording: 'included',
    })))
    .concat(kept.filter(({spare}) => spare.length === 0).flatMap((one) => {
      const before = earlier.get(one.key) ?? []
      const twin = before.find(({element}) => element === one.element)
      earlier.set(one.key, before.concat([one]))
      let repeats = []
      if (twin !== undefined) {
        repeats = [{
          element: pulled(twin.path, one.path), one: one, before: before,
          wording: 'included',
        }]
      } else if (before.length > 0) {
        repeats = [{
          element: one.element, one: one, before: before, wording: 'message',
        }]
      }
      return repeats
    }))
}

module.exports = {
  BINDINGS,
  ROOTS,
  heldOf,
  rankedOf,
  repeatsOf,
  xslt,
}
