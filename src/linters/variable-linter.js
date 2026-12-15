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
 * the corpora where Saxon-HE 12.9 raises 16. The trees are found once a run.
 */

const {expressionsOf} = require('../attributes')
const {expandedOf, attributeOf, nameOf} = require('../expressions')
const {gathered, isValid, parseOf, variableOf, offsetOf} = require('../syntax')
const {importsOf} = require('../import-graph')
const {entered} = require('../roots')
const {holding, named} = require('../tree')
const {metaOf, suppressed, defect} = require('../checks')
const {conditional} = require('../conditions')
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
 * The XSLT elements whose binding children are globals: the top level, and an
 * `xsl:override` replacing a used package's own.
 * @type {Array.<string>}
 */
const GLOBAL = ROOTS.concat(['override'])

/**
 * The XSLT elements pulling in another module.
 * @type {Array.<string>}
 */
const PULLS = ['import', 'include']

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
 * Whether a module may draw on one nobody handed over past what its hrefs
 * name: it pulls in one only a processor works out, or it uses a package.
 * @param {Document} xsl - Parsed stylesheet
 * @return {boolean} - True when a global may come from outside the corpus
 */
const leaks = function(xsl) {
  const buckets = named(xsl).buckets
  const pulls = PULLS.flatMap((local) => buckets.get(`${XSLT} ${local}`) ?? [])
  return (buckets.get(`${XSLT} use-package`) ?? []).length > 0 ||
    pulls.some((element) => attributeOf(element, 'href') === '')
}

/**
 * The files a module reaches through `xsl:import` and `xsl:include`, itself
 * among them, over an adjacency built once for the corpus.
 * @param {string} file - Where the walk starts
 * @param {Map.<string, Array.<string>>} next - What each file pulls in
 * @return {Set.<string>} - The files of its tree
 */
const reaching = function(file, next) {
  const seen = new Set([file])
  const queue = [file]
  while (queue.length > 0) {
    for (const one of next.get(queue.shift()) ?? []) {
      if (!seen.has(one)) {
        seen.add(one)
        queue.push(one)
      }
    }
  }
  return seen
}

/**
 * The tree a module is the entry point of, which is everything it reaches,
 * or nothing where it is none: something in the corpus pulls it in, or no
 * template of it matches the root or names the initial one.
 * @param {string} file - The module's normalized path
 * @param {Document} xsl - Parsed stylesheet
 * @param {Set.<string>} imported - The files something pulls in
 * @param {Map.<string, Array.<string>>} next - What each file pulls in
 * @return {Array.<string>} - The files of its tree
 */
const entryOf = function(file, xsl, imported, next) {
  let tree = []
  if (!imported.has(file) && entered(xsl)) {
    tree = Array.from(reaching(file, next))
  }
  return tree
}

/**
 * The whole trees of the corpus, each the files an entry point reaches, the
 * entry first: a transformation starts at a module nothing in the corpus
 * pulls in whose templates match the root or name the initial one. A tree
 * leaking past the corpus is none, what it reaches being unknown, so a module
 * no whole tree holds is judged by neither check.
 * @param {Array.<{file: string, xsl: Document}>} corpus - Parsed stylesheets
 * @param {Array.<{file: string, to: string}>} imports - What `importsOf` reads
 * @return {Array.<Array.<string>>} - The files of each whole tree
 */
const wholeOf = function(corpus, imports) {
  const held = new Set(corpus.map(({file}) => path.normalize(file)))
  const next = new Map()
  const leaky = new Set()
  for (const edge of imports) {
    if (held.has(edge.to)) {
      next.set(edge.file, (next.get(edge.file) ?? []).concat([edge.to]))
    } else {
      leaky.add(edge.file)
    }
  }
  const imported = new Set(Array.from(next.values()).flat())
  for (const {file, xsl} of corpus) {
    if (leaks(xsl)) {
      leaky.add(path.normalize(file))
    }
  }
  return corpus
    .map(({file, xsl}) => entryOf(path.normalize(file), xsl, imported, next))
    .filter((tree) => tree.length > 0 && !tree.some((one) => leaky.has(one)))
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
    .filter((child) => xslt(root, ROOTS) && xslt(child, BINDINGS.concat(PULLS)))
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
 * declaration order, each with its expanded name, and its imports.
 * @param {string} file - The module rooting the level
 * @param {{documents: Map.<string, Document>, targets: Map.<Element, string>,
 *  levels: Map.<string, object>}} held - The corpus, and the levels read
 * @return {{bindings: Array.<{element: Element, sure: boolean, name: string,
 *  path: Array.<Element>}>, imports: Array.<object>}} - The level
 */
const levelOf = function(file, held) {
  if (!held.levels.has(file)) {
    const declared = declaredIn(file, true, [file], held)
    held.levels.set(file, {
      bindings: declared
        .filter(({element}) => xslt(element, BINDINGS))
        .map((one) => ({...one, name: nameOf(one.element, 'name')})),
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
 * The include that pulls a module into a level a second time. The two paths
 * one of its bindings came in by share a tail, the includes inside the module
 * pulled in again, and the last include of the second path in front of that
 * tail is the one.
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
 * The clashes among a level's bindings, in declaration order. A binding whose
 * name one in front of it holds is reported where it stands, and a binding
 * met a second time at the include pulling its module in again. Each is a
 * redefinition where it and one in front of it are variables.
 * @param {Array.<{element: Element, sure: boolean, name: string,
 *  path: Array.<Element>}>} bindings - Surely compiled, in declaration order
 * @return {Array.<{element: Element, name: string, wording: string,
 *  redefinition: boolean}>} - Where each clash is reported, and how
 */
const repeated = function(bindings) {
  const earlier = new Map()
  return bindings.flatMap((binding) => {
    const before = earlier.get(binding.name) ?? []
    const twin = before.find(({element}) => element === binding.element)
    const redefinition = xslt(binding.element, ['variable']) &&
      before.some(({element}) => xslt(element, ['variable']))
    earlier.set(binding.name, before.concat([binding]))
    let clashing = []
    if (twin !== undefined) {
      clashing = [{
        element: pulled(twin.path, binding.path), name: binding.name,
        wording: 'included', redefinition: redefinition,
      }]
    } else if (before.length > 0 && !paired(binding.element)) {
      clashing = [{
        element: binding.element, name: binding.name,
        wording: 'message', redefinition: redefinition,
      }]
    }
    return clashing
  })
}

/**
 * Whether `redundant-import` reports the include: a later `xsl:include` of
 * its own module, surely compiled, pulls the same module in again. An import
 * stands at another precedence, so it repeats nothing here.
 * @param {Element} include - An include a binding came in by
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
 * The clashes of a level, each binding surely compiled. A binding a redundant
 * include brings in is reported at that include, where `redundant-import`
 * asks the same, and is otherwise judged as gone with it; the rest are judged
 * on their own. A name a shadow works out at run time is none to compare.
 * @param {Array.<{element: Element, sure: boolean, name: string,
 *  path: Array.<Element>}>} bindings - The level's, in declaration order
 * @param {Map.<Element, string>} targets - The module each pull names
 * @return {Array.<{element: Element, name: string, wording: string,
 *  redefinition: boolean}>} - Where each clash is reported, and how
 */
const faultsOf = function(bindings, targets) {
  const kept = bindings
    .filter(({sure, name}) => sure && name !== '')
    .map((binding) => ({
      ...binding,
      spare: binding.path.filter((include) => redundant(include, targets)),
    }))
  return kept
    .flatMap(({element, name, spare}) => spare.map((include) => ({
      element: include, name: name, wording: 'included',
      redefinition: xslt(element, ['variable']),
    })))
    .concat(repeated(kept.filter(({spare}) => spare.length === 0)))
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
  const held = {
    documents: new Map(
      corpus.map(({file, xsl}) => [path.normalize(file), xsl]),
    ),
    targets: new Map(imports.map(({node, to}) => [node, to])),
    levels: new Map(),
  }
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
 * Whether a name as written resolves to an expanded one at the element: a
 * prefix bound nowhere is XPST0081 rather than this check's fault, and a
 * report here would name the wrong one.
 * @param {Element} element - The element holding the reference
 * @param {string} written - The name as written
 * @return {boolean} - True when its prefix, if any, is bound there
 */
const resolvable = function(element, written) {
  const colon = written.indexOf(':')
  return written.startsWith('Q{') || colon < 0 ||
    element.lookupNamespaceURI(written.slice(0, colon)) !== null
}

/**
 * The references an expression makes that no binding in scope declares, in
 * some whole tree holding it.
 * @param {{node: Node, expression: string, pattern: boolean}} found - Record
 * @param {Array.<Set.<string>>} known - The globals of each tree holding it
 * @return {Array.<{found: object, at: number}>} - Where each one stands
 */
const undefinedIn = function(found, known) {
  const element = holding(found.node)
  const references = gathered(found, ['variable'])
  let loose = []
  if (references.length > 0) {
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
