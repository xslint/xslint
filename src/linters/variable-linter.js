/*
 * SPDX-FileCopyrightText: Copyright (c) 2025-2026 Max Trunnikov
 * SPDX-License-Identifier: MIT
 */

/*
 * Two checks of #208's name-resolution tier, judged over the import tree of a
 * whole stylesheet: `undefined-variable`, a `$name` no binding in scope
 * declares (XPST0008), and `duplicate-global-binding`, a global bound twice
 * at one import precedence with no binding of its name standing higher
 * (XTSE0630). Globals are known only for a whole stylesheet, so a module is
 * judged against each tree an entry point makes, and a library no such tree
 * holds is left alone: judging every module drew 96 undefined variables over
 * the corpora where Saxon-HE 12.9 raises 16. The trees are found once a run,
 * through `wholeOf` in `src/roots.js`.
 */

const {expressionsOf, whole} = require('../attributes')
const {expandedOf, nameOf, resolvable} = require('../expressions')
const {gathered, isValid, parseOf, variableOf, offsetOf} = require('../syntax')
const {importsOf} = require('../import-graph')
const {
  BINDINGS, ROOTS, heldOf, rankedOf, repeatsOf, xslt,
} = require('../precedence')
const {wholeOf} = require('../roots')
const {holding, named} = require('../tree')
const {metaOf, suppressed, defect} = require('../checks')
const {conditional} = require('../conditions')
const {PROXY, documentary} = require('../literals')
const {TOKENS, TRIVIA} = require('../tokens')
const {DECIMAL, MODERN, XSLT, since, versionOf} = require('../xsl-version')
const {logger} = require('../logger')
const path = require('path')

/**
 * Name of the check reading a reference against the bindings in scope.
 * @type {string}
 */
const CHECK = 'undefined-variable'

/**
 * Name of the check reading the globals of one import precedence.
 * @type {string}
 */
const DUPLICATE = 'duplicate-global-binding'

/**
 * Names of the checks this linter owns.
 * @type {Array.<string>}
 */
const names = [CHECK, DUPLICATE]

/**
 * Defect metadata of each check, by its name.
 * @type {{[check: string]: {severity: string, message: string}}}
 */
const META = {[CHECK]: metaOf(CHECK), [DUPLICATE]: metaOf(DUPLICATE)}

/**
 * The XSLT elements whose binding children are globals: the top level, and an
 * `xsl:override` replacing a used package's own.
 * @type {Array.<string>}
 */
const GLOBAL = ROOTS.concat(['override'])

/**
 * The names an `xsl:catch` binds for what it caught, in the namespace of
 * XPath's errors, XSLT 3.0 §8.3 naming them.
 * @type {Array.<string>}
 */
const CAUGHT = ['code', 'description', 'value', 'module', 'line-number',
  'column-number', 'additional', 'map']
  .map((local) => `Q{http://www.w3.org/2005/xqt-errors}${local}`)

/**
 * The name an `xsl:accumulator-rule` binds for the accumulator's value.
 * @type {string}
 */
const VALUE = 'Q{}value'

/**
 * Every `xsl:variable` and `xsl:param` a document holds, off the walk the
 * run has already taken.
 * @param {Document} xsl - Parsed stylesheet
 * @return {Array.<Element>} - The binding elements
 */
const bindingsOf = function(xsl) {
  const buckets = named(xsl).buckets
  return BINDINGS.flatMap((local) => buckets.get(`${XSLT} ${local}`) ?? [])
}

/**
 * The globals of every whole tree holding each module.
 * @param {Array.<{file: string, xsl: Document}>} corpus - Parsed stylesheets
 * @param {Array.<Array.<string>>} wholes - The files of each whole tree
 * @return {Map.<string, Array.<Set.<string>>>} - Each file's trees' globals
 */
const treesOf = function(corpus, wholes) {
  const declared = new Map(corpus.map(({file, xsl}) => [
    path.normalize(file),
    bindingsOf(xsl)
      .filter((element) => xslt(element.parentNode, GLOBAL))
      .map((element) => nameOf(element, 'name')),
  ]))
  const trees = new Map()
  for (const tree of wholes) {
    const known = new Set(tree.flatMap((one) => declared.get(one)))
    for (const one of tree) {
      trees.set(one, (trees.get(one) ?? []).concat([known]))
    }
  }
  return trees
}

/**
 * Whether `duplicate-param-name` reports the binding already: a parameter a
 * sibling parameter in front of it names alike, neither carrying a
 * `use-when`, which leaves one defect to each fault.
 * @param {Element} element - A binding no `use-when` may drop
 * @return {boolean} - True when the other check reports it
 */
const paired = function(element) {
  const name = nameOf(element, 'name')
  let sibling = element.previousSibling
  let found = false
  while (sibling !== null && !found) {
    found = xslt(element, ['param']) && xslt(sibling, ['param']) &&
      !conditional(sibling) && nameOf(sibling, 'name') === name
    sibling = sibling.previousSibling
  }
  return found
}

/**
 * The clashes of a level, each binding surely compiled, where `repeatsOf`
 * places them. A parameter `paired` names is the other check's, and a name a
 * shadow works out at run time is none to compare. Each is a redefinition
 * where it and one in front of it are variables.
 * @param {Array.<{element: Element, sure: boolean, name: string,
 *  path: Array.<Element>}>} bindings - The level's, in declaration order
 * @param {Map.<Element, string>} targets - The module each pull names
 * @return {Array.<{element: Element, name: string, wording: string,
 *  redefinition: boolean}>} - Where each clash is reported, and how
 */
const faultsOf = function(bindings, targets) {
  return repeatsOf(
    bindings
      .filter(({sure, name}) => sure && name !== '')
      .map((binding) => ({...binding, key: binding.name})),
    targets,
  )
    .filter(({one, wording}) => wording === 'included' || !paired(one.element))
    .map(({element, one, before, wording}) => ({
      element: element,
      name: one.name,
      wording: wording,
      redefinition: xslt(one.element, ['variable']) &&
        before.some((other) => xslt(other.element, ['variable'])),
    }))
}

/**
 * The clashes a whole tree holds at one import precedence. From XSLT 2.0 a
 * binding of the name standing higher excuses one; under XSLT 1.0 xsltproc
 * still refuses a redefinition, so a tree whose entry declares a version
 * below 2.0 answers for those, and one declaring none or no decimal does not
 * (#851). Levels are read from the highest precedence down.
 * @param {string} entry - The entry point of the tree
 * @param {object} held - The corpus, and the levels read, as `levelOf` takes
 * @return {Array.<{element: Element, wording: string}>} - The clashes
 */
const clashesOf = function(entry, held) {
  const higher = new Set()
  const version = versionOf(held.documents.get(entry))
  const strict = DECIMAL.test(version) && !since(version, MODERN)
  return rankedOf(entry, true, [entry], held).reverse()
    .flatMap(({level, sure}) => {
      let clashing = []
      if (sure) {
        clashing = faultsOf(level.bindings, held.targets)
          .filter(({name, redefinition}) =>
            !higher.has(name) || (strict && redefinition))
      }
      level.bindings.forEach(({name}) => higher.add(name))
      return clashing
    })
}

/**
 * Defects for every global a whole tree binds twice at one import
 * precedence, once each however many trees do, in the order of the corpus.
 * @param {Array.<{file: string, xsl: Document}>} corpus - Parsed stylesheets
 * @param {Array.<{node: Element, to: string}>} imports - What `importsOf`
 *  reads
 * @param {Array.<Array.<string>>} wholes - The files of each whole tree
 * @return {Array.<object>} - Defects found
 */
const duplicatesOf = function(corpus, imports, wholes) {
  const held = heldOf(corpus, imports)
  const clashing = new Map(wholes
    .flatMap((tree) => clashesOf(tree[0], held))
    .map(({element, wording}) => [element, wording]))
  return corpus.flatMap(({file, xsl}) =>
    Array.from(xsl.documentElement.childNodes)
      .filter((child) => clashing.has(child))
      .map((element) => ({
        name: DUPLICATE,
        severity: META[DUPLICATE].severity,
        message: META[DUPLICATE][clashing.get(element)],
        file: file,
        line: element.lineNumber,
        pos: element.columnNumber,
      })))
}

/**
 * The names the XSLT tree binds at the node a reference stands in: the
 * bindings in front of it and of each ancestor below the top level, which is
 * where a local variable reaches, and what an `xsl:accumulator-rule` or an
 * `xsl:catch` above it binds of its own accord. A text value template stands
 * in its own text node, so a binding beside that node is in front of it.
 * @param {Node} start - The text node or element holding the reference
 * @return {Set.<string>} - The expanded names in scope, globals aside
 */
const localsOf = function(start) {
  const taken = new Set()
  let node = start
  while (node.parentNode?.nodeType === 1 && !xslt(node.parentNode, ROOTS)) {
    let sibling = node.previousSibling
    while (sibling !== null) {
      if (xslt(sibling, BINDINGS)) {
        taken.add(nameOf(sibling, 'name'))
      }
      sibling = sibling.previousSibling
    }
    if (xslt(node, ['accumulator-rule'])) {
      taken.add(VALUE)
    }
    if (xslt(node, ['catch'])) {
      CAUGHT.forEach((name) => taken.add(name))
    }
    node = node.parentNode
  }
  return taken
}

/**
 * The name standing behind the `$` at a token index, joined the way
 * `variableOf` joins one: a braced URI and the local name behind it, or a
 * lexical QName alone.
 * @param {Array.<{type: string, value: string}>} tokens - The tokens
 * @param {number} at - The index of the `$`
 * @return {string} - The name as written
 */
const spelledAt = function(tokens, at) {
  const rest = tokens.slice(at + 1).filter(
    (token) => !TRIVIA.includes(token.type),
  )
  let name = rest[0].value
  if (rest[0].type === TOKENS.URI) {
    name = `${rest[0].value}${rest[1].value}`
  }
  return name
}

/**
 * The names an expression binds itself, in a `for`, `let`, `some` or `every`
 * clause or as a parameter of an inline function, whose signature holds no
 * `$` but its parameters'. Any of them anywhere in the expression counts, a
 * wider reach than XPath's own and so never a report on a name it binds.
 * @param {{node: Node, expression: string, pattern: boolean}} found - Record
 * @return {Array.<string>} - The names as written
 */
const ownOf = function(found) {
  const tokens = parseOf(found).tokens
  const clauses = gathered(found, ['binding']).map(
    (node) => spelledAt(tokens, node.from),
  )
  const params = gathered(found, ['inline']).flatMap((node) => {
    const taken = []
    for (let at = node.from; tokens[at].type !== TOKENS.LBRACE; at++) {
      if (tokens[at].type === TOKENS.DOLLAR) {
        taken.push(spelledAt(tokens, at))
      }
    }
    return taken
  })
  return clauses.concat(params)
}

/**
 * Whether the static phase reads the expression wherever it stands, top-level
 * data included: a `use-when` in either spelling, a `_use-when`, or a brace
 * of a shadow attribute on an XSLT element or what stands in for one in data
 * (#1316). Saxon ignores an `xsl:_use-when` on any other element (#1306).
 * @param {{node: Node, start: number}} found - A record `expressionsOf` yielded
 * @return {boolean} - True when a processor evaluates it before compiling
 */
const statically = function(found) {
  const name = found.node.nodeName
  const shadowed = name.startsWith('_') &&
    [XSLT, PROXY].includes(found.node.ownerElement?.namespaceURI)
  return whole(found, 'use-when') || whole(found, '_use-when') ||
    (shadowed && !whole(found, name))
}

/**
 * The references an expression makes that no binding in scope declares, in
 * some whole tree holding it. An expression in top-level data makes none,
 * since no processor compiles it, unless the static phase reads it there.
 * @param {{node: Node, expression: string, pattern: boolean}} found - Record
 * @param {Array.<Set.<string>>} known - The globals of each tree holding it
 * @return {Array.<{found: object, at: number}>} - Where each one stands
 */
const undefinedIn = function(found, known) {
  const element = holding(found.node)
  const references = gathered(found, ['variable'])
  let loose = []
  if (references.length > 0 &&
    (!documentary(element) || statically(found))) {
    const own = ownOf(found).map((one) => expandedOf(element, one))
    const locals = localsOf(found.node.ownerElement ?? found.node)
    loose = references.filter((reference) => {
      const written = variableOf(found, reference)
      const name = expandedOf(element, written)
      return resolvable(element, written) && !own.includes(name) &&
        !locals.has(name) && known.some((tree) => !tree.has(name))
    })
  }
  return loose.map((reference) => ({found, at: offsetOf(found, reference)}))
}

/**
 * Lint the corpus for a variable reference no binding in scope declares, and
 * for a global bound twice at one import precedence.
 * @param {Array.<{file: string, content: string, xsl: Document}>} corpus -
 *  Parsed stylesheets
 * @param {Array.<string>} suppressions - Array of suppressed checks
 * @return {{name: string, severity: string, message: string, file: string,
 *  line: number, pos: number}[]} - Defects found
 */
const lintByVariable = function(corpus, suppressions = []) {
  logger.debug(`Variable linting started`)
  const imports = importsOf(corpus)
  const wholes = wholeOf(corpus, imports)
  let defects = []
  if (!suppressed(CHECK, suppressions)) {
    const trees = treesOf(corpus, wholes)
    defects = corpus.flatMap((source) => {
      const known = trees.get(path.normalize(source.file)) ?? []
      return expressionsOf(source.xsl)
        .filter((found) => known.length > 0 && isValid(found))
        .flatMap((found) => undefinedIn(found, known))
        .map(({found, at}) => defect(CHECK, META[CHECK], source, found, at))
    })
  }
  if (!suppressed(DUPLICATE, suppressions)) {
    defects = defects.concat(duplicatesOf(corpus, imports, wholes))
  }
  logger.debug(`Found ${defects.length} variable defects`)
  return defects
}

module.exports = {
  lintByVariable,
  names,
}
