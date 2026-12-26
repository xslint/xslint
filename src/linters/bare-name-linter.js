/*
 * SPDX-FileCopyrightText: Copyright (c) 2025-2026 Max Trunnikov
 * SPDX-License-Identifier: MIT
 */

const {calls, gathered, isValid, parseOf, tokensOf} = require('../syntax')
const {metaOf, suppressed, defect} = require('../checks')
const {expressionsOf, whole} = require('../attributes')
const {TOKENS} = require('../tokens')
const {holding} = require('../tree')
const {XSLT} = require('../xsl-version')
const {EDGES, attributeOf, saidOf} = require('../expressions')
const {logger} = require('../logger')

/**
 * Name of the check this linter owns.
 * @type {string}
 */
const CHECK = 'confusing-variable-and-node'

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
 * The attribute this check reads.
 * @type {string}
 */
const SELECT = 'select'

/**
 * The XSLT element a name may collide with.
 * @type {string}
 */
const DECLARES = 'variable'

/**
 * The XSLT elements declaring a local name, each hiding every variable of that
 * name behind it: a parameter of a template, an iteration, or a function takes
 * the name as fully as a variable does (#1529).
 * @type {Array.<string>}
 */
const LOCALS = [DECLARES, 'param']

/**
 * The XSLT instructions whose `@select` chooses nodes, every one of which a
 * bare name can be confused in. `xsl:apply-templates` was the whole list until
 * #560, and a `select="items"` reads the child element in all four alike.
 * @type {Array.<string>}
 */
const SELECTING = ['apply-templates', 'copy-of', 'for-each', 'value-of']

/**
 * The attribute a variable declares its name in.
 * @type {string}
 */
const NAME = 'name'

/**
 * The attributes a variable binds a value in, the second being the shadow
 * spelling XSLT 3.0 gives any attribute of an XSLT element. A variable bound
 * by content instead holds a tree of its own, which is why the two are asked
 * for (#922).
 * @type {Array.<string>}
 */
const BINDS = [SELECT, `_${SELECT}`]

/**
 * The name a variable takes in either spelling, the gaps at its edges stripped
 * as a processor strips them from a name before it reads one, and empty where
 * a shadow computes it (#1500).
 * @param {Element} variable - The variable declaring it
 * @return {string} - The name a bare one is compared with
 */
const spelling = function(variable) {
  return attributeOf(variable, NAME).replace(EDGES, '')
}

/**
 * Whether the node is a local declaration spelling the name it takes, which
 * hides whatever variable of that name stands behind it (#1529).
 * @param {Node} node - A node of the stylesheet
 * @return {boolean} - True when it takes a name it spells
 */
const declaring = function(node) {
  return node.nodeType === 1 && node.namespaceURI === XSLT &&
    LOCALS.includes(node.localName) && spelling(node) !== ''
}

/**
 * Whether the node is an `xsl:variable` binding a name it spells to an
 * expression, the only declaration a bare name can be confused with. A
 * variable bound by content holds a parentless tree instead, whose nodes
 * belong to no document, so `node() except $errors` subtracts nothing and the
 * bare name beside it is the element the template meant to replace (#922).
 * @param {Node} node - A node of the stylesheet
 * @return {boolean} - True when it takes a name a bare one collides with
 */
const binding = function(node) {
  return declaring(node) && node.localName === DECLARES &&
    BINDS.some((one) => node.hasAttribute(one))
}

/**
 * Whether the node is a local declaration whose shadow computes its name,
 * which may then be any name at all, a bare one among them, so whatever it
 * stands in front of may be the variable it hides (#1528, #1529).
 * @param {Node} node - A node of the stylesheet
 * @return {boolean} - True when no name can be read off it
 */
const vague = function(node) {
  return node.nodeType === 1 && node.namespaceURI === XSLT &&
    LOCALS.includes(node.localName) && node.hasAttribute(`_${NAME}`) &&
    saidOf(node, NAME).length === 0
}

/**
 * The standard functions answering nodes, the one open door into a closed set:
 * whatever else a call answers may be atomic, so a variable bound to it holds
 * nothing a bare name could have meant to select (#1043).
 * @type {Array.<string>}
 */
const NODAL = ['key', 'id', 'idref', 'element-with-id', 'document', 'doc',
  'collection', 'root', 'outermost', 'innermost']

/**
 * The node kinds yielding a step or a reference to what is already bound.
 * @type {Array.<string>}
 */
const LEAVES = ['step', 'variable']

/**
 * The node kinds whose first child is the expression they stand over.
 * @type {Array.<string>}
 */
const FILTERED = ['filter', 'parenthesized']

/**
 * The node kinds combining node sequences, a union and an `intersect` or an
 * `except` alike, each yielding nodes where every operand does.
 * @type {Array.<string>}
 */
const COMBINED = ['union', 'intersect']

/**
 * The node kinds answering what their last operand yields, a path and a
 * mapping; a path with none is the root.
 * @type {Array.<string>}
 */
const TRAILED = ['path', 'simple-map']

/**
 * The namespace of XML Schema, whose types an `as` names an atomic value by.
 * @type {string}
 */
const SCHEMA = 'http://www.w3.org/2001/XMLSchema'

/**
 * Every expression of a document, keyed by the element holding it, indexed
 * once per document rather than searched once per variable.
 * @type {WeakMap.<Document, Map.<Element, Array.<object>>>}
 */
const INDEXED = new WeakMap()

/**
 * Whether an expression is known to yield nodes, which a closed set of shapes
 * does: a step, a variable, a filter over one, a union or an intersection of
 * them, a path or a mapping ending in one, and a call on `NODAL`. Every other
 * shape may answer an atomic value, the list of those being open (#1043).
 * @param {{node: Node, expression: string, pattern: boolean}} found - Record
 * @param {object} node - A node of its tree
 * @return {boolean} - Whether it yields nodes alone
 */
const nodal = function(found, node) {
  const kids = node.children
  let answer = LEAVES.includes(node.kind) ||
    NODAL.some((name) => calls(found, node, name))
  if (FILTERED.includes(node.kind) && kids.length > 0) {
    answer = nodal(found, kids[0])
  } else if (COMBINED.includes(node.kind)) {
    answer = kids.every((kid) => nodal(found, kid))
  } else if (TRAILED.includes(node.kind)) {
    answer = kids.length === 0 || nodal(found, kids[kids.length - 1])
  }
  return answer
}

/**
 * Whether a variable is known to hold nodes: no `as` naming a type of XML
 * Schema's, and a `select` whose shape yields nodes. Spelling any other one
 * where a node is selected may be a type error, so no fix offers it (#1001,
 * #1043).
 * @param {Element} variable - The `xsl:variable` a bare name collides with
 * @return {boolean} - Whether it is bound to nodes
 */
const selectable = function(variable) {
  const document = variable.ownerDocument
  if (!INDEXED.has(document)) {
    const index = new Map()
    for (const record of expressionsOf(document)) {
      const held = holding(record.node)
      if (!index.has(held)) {
        index.set(held, [])
      }
      index.get(held).push(record)
    }
    INDEXED.set(document, index)
  }
  const record = INDEXED.get(document).get(variable).find(
    (one) => BINDS.some((name) => whole(one, name)),
  )
  const type = attributeOf(variable, 'as').trim().split(':')
  const typed = type.length > 1 &&
    variable.lookupNamespaceURI(type[0]) === SCHEMA
  return !typed && record !== undefined && isValid(record) &&
    nodal(record, parseOf(record).tree)
}

/**
 * The global names of each stylesheet, remembered against it: they depend on
 * the document alone, where the scan asking for them runs once per expression.
 * @type {WeakMap}
 */
const GLOBALS = new WeakMap()

/**
 * The stylesheet's own top-level `xsl:variable` declarations under the names
 * they take, in scope in every template it holds however the two are ordered
 * (#560).
 * @param {Document} xsl - The stylesheet the element stands in
 * @return {Map.<string, Element>} - Its globals by name
 */
const globals = function(xsl) {
  if (!GLOBALS.has(xsl)) {
    GLOBALS.set(xsl, new Map(
      Array.from(xsl.documentElement.childNodes)
        .filter(binding)
        .map((node) => [spelling(node), node]),
    ))
  }
  return GLOBALS.get(xsl)
}

/**
 * The variables in scope at the element, each under its name, the nearest
 * one taking it, read off the siblings in front of the element and of each
 * ancestor below the stylesheet's children, then its globals (#1001). A name
 * behind a computed one maps to that local (#1528), and one whose nearest
 * declaration binds no expression drops out (#1529).
 * @param {Element} element - The element the bare name stands in
 * @return {Map.<string, Element>} - The variables in scope there
 */
const declared = function(element) {
  const taken = new Map()
  let veil = undefined
  let node = element
  while (node.parentNode.nodeType === 1 &&
    node.parentNode !== element.ownerDocument.documentElement) {
    let sibling = node.previousSibling
    while (sibling !== null) {
      if (vague(sibling)) {
        veil = veil ?? sibling
      } else if (declaring(sibling) && !taken.has(spelling(sibling))) {
        taken.set(spelling(sibling), veil ?? sibling)
      }
      sibling = sibling.previousSibling
    }
    node = node.parentNode
  }
  for (const [name, global] of globals(element.ownerDocument)) {
    if (!taken.has(name)) {
      taken.set(name, veil ?? global)
    }
  }
  return new Map(
    Array.from(taken).filter(([, node]) => vague(node) || binding(node)),
  )
}

/**
 * The steps that open a path, which are the only ones a variable name can be
 * confused at: a name deeper in a path is a child of whatever stands in front
 * of it. A union has as many heads as it has branches, so `x | title/y` holds
 * one where the text this replaces read the front of the value and saw none.
 * A predicate is asked of another context node, so nothing in one is (#1001).
 * @param {{node: Node, expression: string, pattern: boolean}} found - The
 *  expression, whole, as `expressionsOf` yields it
 * @return {Array.<object>} - The head steps found
 */
const heads = function(found) {
  const below = (node) => node.children.flatMap(
    (kid) => [kid].concat(below(kid)),
  )
  const inner = new Set(
    gathered(found, ['path']).flatMap((path) => path.children.slice(1))
      .concat(gathered(found, ['predicate']).flatMap(below)),
  )
  return gathered(found, ['step']).filter((step) => !inner.has(step))
}

/**
 * The bare names the expression opens a path with that a variable in scope has
 * taken, each with the fix spelling the variable where it holds nodes. A step
 * is read for the name it *tests* rather than for the text it begins with, so
 * `@title`, `child::title` and `*` are none of them this construct, where a
 * `title[1]`, a gapped ` title/x` and every union branch but the first are.
 * @param {{node: Node, expression: string, pattern: boolean}} found - The
 *  expression, whole, as `expressionsOf` yields it
 * @param {Map.<string, Element>} taken - The variables in scope, by name
 * @return {Array.<{at: number, fix: ?object}>} - The names found
 */
const confused = function(found, taken) {
  const results = []
  for (const step of heads(found)) {
    const first = tokensOf(found, step)[0]
    if (first.type === TOKENS.NAME && taken.has(first.value)) {
      let fix = undefined
      if (!vague(taken.get(first.value)) &&
        selectable(taken.get(first.value))) {
        fix = {value: first.value, replacement: `$${first.value}`}
      }
      results.push({at: first.start, fix})
    }
  }
  return results
}

/**
 * The variables in scope where the record stands, or nothing where it is not
 * one this check reads: it wants the whole `@select` of a selecting
 * instruction. Those are the declarations in scope there, and behind them the
 * stylesheet's globals (#560, #788, #1001).
 * @param {{node: Node, start: number, pattern: boolean}} found - The record
 * @return {?Map.<string, Element>} - The variables in scope there, or nothing
 *  where it is not the attribute this check reads
 */
const selecting = function(found) {
  let taken = null
  const element = holding(found.node)
  if (whole(found, SELECT) && element.namespaceURI === XSLT &&
    SELECTING.includes(element.localName)) {
    taken = declared(element)
  }
  return taken
}

/**
 * Lint the valid expressions a stylesheet carries for an `xsl:apply-templates`
 * selecting a node by a name a variable in scope has already taken, where the
 * bare name picks the child element and the author usually meant the variable.
 * The name is the tree's answer rather than the front of the attribute's text,
 * a step saying what it tests where a `starts-with` read characters.
 * @param {Array.<{source: object, found: object}>} expressions - The valid
 *  expressions the validator kept, each paired with the file it came from
 * @param {Array.<string>} suppressions - Array of suppressed checks
 * @return {{name: string, severity: string, message: string, file: string,
 *  line: number, pos: number, fix: object}[]} - Defects found
 */
const lintByBareName = function(expressions, suppressions = []) {
  logger.debug(`Bare name linting started`)
  const defects = []
  if (!suppressed(CHECK, suppressions)) {
    for (const {source, found} of expressions) {
      const taken = selecting(found)
      if (taken) {
        for (const {at, fix} of confused(found, taken)) {
          defects.push(defect(CHECK, META, source, found, at, fix))
        }
      }
    }
  }
  logger.debug(`Found ${defects.length} bare name defects`)
  return defects
}

module.exports = {
  lintByBareName,
  names,
}
