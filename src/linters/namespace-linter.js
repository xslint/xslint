/*
 * SPDX-FileCopyrightText: Copyright (c) 2025-2026 Max Trunnikov
 * SPDX-License-Identifier: MIT
 */

const {expressionsOf, whole} = require('../attributes')
const {called} = require('../calls')
const {metaOf, suppressed} = require('../checks')
const {deletion, standsAt} = require('../fixes')
const {
  blanked, carried, lineageOf, named, qualifies, qualifying, readOf,
  recordsOf, scopesOf, spelled, spoken, unfolded, voiced,
} = require('../literals')
const {logger} = require('../logger')
const {
  FUNCTIONS, SCHEMA, calls, casts, gathered, isValid, parseOf, stringOf,
} = require('../syntax')
const {GAPS, TOKENS} = require('../tokens')
const {XSLT} = require('../xsl-version')

/**
 * Name of the check this linter owns.
 * @type {string}
 */
const CHECK = 'redundant-namespace-declarations'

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
 * The prefix a namespace declaration binds, or null when the attribute is not
 * one (`xmlns:foo` binds `foo`; a plain attribute or the default `xmlns` binds
 * nothing).
 * @param {string} name - Attribute name
 * @return {?string} - The bound prefix, or null
 */
const declared = function(name) {
  let prefix = null
  if (name.startsWith('xmlns:')) {
    prefix = name.slice('xmlns:'.length)
  }
  return prefix
}

/**
 * The two standard attributes that name namespace prefixes as bare tokens
 * rather than inside a qualified name, so a scan looking for `prefix:` cannot
 * see them.
 * @type {Array.<string>}
 */
const LISTS = ['exclude-result-prefixes', 'extension-element-prefixes']

/**
 * The two attributes of `xsl:namespace-alias`, each naming one bare prefix;
 * deleting a declaration either names leaves XTSE0812 behind (#999).
 * @type {Array.<string>}
 */
const ALIASES = ['stylesheet-prefix', 'result-prefix']

/**
 * The elements binding a script's functions to the namespace one bare prefix
 * resolves to, each as its namespace, its local name, and the attribute naming
 * the prefix: the XSLT 1.1 draft's script, the one MSXML, EXSLT and Saxon under
 * both its namespaces each spell, and Xalan's component under its namespace
 * and the older one it still reads (#1471).
 * @type {Array.<[string, string, string]>}
 */
const SCRIPTS = [
  [XSLT, 'script', 'implements-prefix'],
  ['urn:schemas-microsoft-com:xslt', 'script', 'implements-prefix'],
  ['http://saxon.sf.net/', 'script', 'implements-prefix'],
  ['http://icl.com/saxon', 'script', 'implements-prefix'],
  ['http://exslt.org/functions', 'script', 'implements-prefix'],
  ['http://xml.apache.org/xalan', 'component', 'prefix'],
  ['http://xml.apache.org/xslt', 'component', 'prefix'],
]

/**
 * The prefixes an element names bare. The spelling depends on what the element
 * is: on an XSLT element a prefix list stands unprefixed, while on a literal
 * result element it is `xsl:exclude-result-prefixes`, an unprefixed one there
 * being text bound for the result tree. A script of `SCRIPTS` spells its prefix
 * in a plain attribute. `#default` and `#all` bind no prefix, matching nothing.
 * @param {Element} element - The element to read
 * @return {Array.<string>} - The tokens its prefix lists hold
 */
const listed = function(element) {
  let names = LISTS
  if (element.namespaceURI === XSLT && element.localName === 'namespace-alias') {
    names = ALIASES
  }
  return names.flatMap((name) => spelled(element, name)).concat(
    SCRIPTS.filter(([uri, local]) => element.namespaceURI === uri &&
      element.localName === local)
      .flatMap(([, , name]) =>
        (element.getAttribute(name) || '').split(GAPS).filter(Boolean)),
  )
}

/**
 * Whether an element or an attribute of one is named with a prefix, which the
 * parser binds whether a processor compiles the element or not; a namespace
 * declaration names nothing.
 * @param {Array.<Element>} elements - The elements to read
 * @param {string} prefix - Prefix to look for
 * @return {boolean} - True when a name spells the prefix
 */
const bound = function(elements, prefix) {
  const qualifier = `${prefix}:`
  return elements.some((element) =>
    element.nodeName.startsWith(qualifier) ||
      Array.from(element.attributes).some(
        (attribute) =>
          !declared(attribute.name) && attribute.name.startsWith(qualifier),
      ),
  )
}

/**
 * Whether a prefix is used anywhere in the document: by a name it `bound`s,
 * a qualified name inside an expression or a literal it holds, the text of a
 * value no expression covers, a name `named` finds in what an element says,
 * or a prefix list naming it.
 * @param {Array.<Element>} elements - Every element of the document
 * @param {{streams: Array.<Array>, texts: Array.<string>,
 *  prose: Array.<string>}} read - What the document says, as {@link readOf}
 *  and {@link said} read it
 * @param {string} prefix - Prefix to look for
 * @return {boolean} - True when the prefix is used
 */
const used = function(elements, read, prefix) {
  const pattern = qualifying(prefix)
  const name = named(prefix)
  return bound(elements, prefix) ||
    elements.some((element) => listed(element).includes(prefix)) ||
    read.texts.some((text) => pattern.test(text)) ||
    read.prose.some((text) => name.test(text)) ||
    read.streams.some((tokens) => qualifies(tokens, prefix, pattern))
}

/**
 * Whether a declaration binds a prefix nothing in the document uses, `xml`
 * being bound whether declared or not, and no element a `use-when` excludes
 * names, since the parser reads it all the same (#1499).
 * @param {Array.<Element>} elements - Every element of the document
 * @param {{streams: Array.<Array>, texts: Array.<string>,
 *  prose: Array.<string>}} read - What the document says, as {@link used}
 *  reads it
 * @param {?string} prefix - The prefix it binds, or null for no declaration
 * @param {Array.<Element>} pruned - Every element excluded, as written
 * @return {boolean} - True when the declaration names nothing
 */
const idle = function(elements, read, prefix, pruned) {
  return prefix !== null && prefix !== 'xml' &&
    !used(elements, read, prefix) && !bound(pruned, prefix)
}

/**
 * The functions that compile a string as XPath against the namespaces in
 * scope where they are named, under the namespace each stands in: all of
 * EXSLT's dynamic module, Saxon's two under its own URI and its 6.5 one, and
 * the alias of `dyn:evaluate` Xalan keeps.
 * @type {Array.<[string, Array.<string>]>}
 */
const EVALUATING = [
  ['http://exslt.org/dynamic', ['closure', 'evaluate', 'map', 'max', 'min', 'sum']],
  ['http://saxon.sf.net/', ['evaluate', 'expression']],
  ['http://icl.com/saxon', ['evaluate', 'expression']],
  ['http://xml.apache.org/xalan', ['evaluate']],
]

/**
 * The standard functions that ask an element which namespaces it holds, as
 * the `namespace::` axis does, or resolve a name against them.
 * @type {Array.<string>}
 */
const INSPECTING = [
  'in-scope-prefixes', 'namespace-uri-for-prefix', 'resolve-QName',
]

/**
 * The two spellings of the attribute giving `xsl:evaluate` the element whose
 * namespaces its expression resolves against.
 * @type {Array.<string>}
 */
const CONTEXTS = ['namespace-context', '_namespace-context']

/**
 * Whether a record names a function compiling a string as XPath, by a call,
 * an arrow or a named reference, which keeps the namespaces in scope too.
 * @param {{node: Node, expression: string, pattern: boolean}} found - Record
 * @return {boolean} - True when it names one
 */
const evaluating = function(found) {
  return called(found, parseOf(found)).some(({key}) =>
    EVALUATING.some(([uri, locals]) =>
      locals.some((local) => key.startsWith(`{${uri}}${local}#`))))
}

/**
 * Whether a call reads the stylesheet it stands in: `doc`, or `document` with
 * no second argument to resolve against, of an empty URI or the static base
 * one, unless it only lends a `document` call the base it resolves against.
 * @param {{node: Node, expression: string, pattern: boolean}} found - Record
 * @param {object} node - A call of its tree
 * @return {boolean} - True when the call reads the stylesheet
 */
const reflexive = function(found, node) {
  return (calls(found, node, 'doc') ||
    (calls(found, node, 'document') && node.children.length === 1)) &&
    node.children.slice(0, 1).some((first) => stringOf(found, first) === '' ||
      calls(found, first, 'static-base-uri')) &&
    !gathered(found, ['call']).some((call) =>
      calls(found, call, 'document') && call.children[1] === node)
}

/**
 * Whether a record reads namespace nodes: by the axis, by a call asking them,
 * or as the `namespace-context` an `xsl:evaluate` resolves against.
 * @param {{node: Node, expression: string, pattern: boolean}} found - Record
 * @return {boolean} - True when it reads them
 */
const inspecting = function(found) {
  return parseOf(found).tokens
    .some((token) => token.type === TOKENS.NAMESPACE) ||
    CONTEXTS.some((name) => whole(found, name)) ||
    gathered(found, ['call']).some((node) =>
      INSPECTING.some((local) => calls(found, node, local)))
}

/**
 * The standard functions whose value names no prefix whatever they are
 * given: a local name, an identifier, or an integer.
 * @type {Array.<string>}
 */
const PLAIN = [
  'local-name', 'generate-id', 'count', 'position', 'last', 'string-length',
]

/**
 * The kinds of node making a number, a date, a time or a duration, none of
 * which opens with a prefix.
 * @type {Array.<string>}
 */
const ARITHMETIC = ['sum', 'product', 'unary']

/**
 * Whether a node's value names no prefix: a number, a string with no colon,
 * what `ARITHMETIC` makes, a call of `PLAIN`, or a conditional each branch of
 * which, or a bracket or path the last part of which, is one too.
 * @param {{node: Node, expression: string, pattern: boolean}} found - Record
 * @param {object} node - A node of its tree
 * @return {boolean} - True when the value names no prefix
 */
const plain = function(found, node) {
  const outcomes = {
    conditional: node.children.slice(1),
    parenthesized: node.children.slice(-1),
    path: node.children.slice(-1),
  }[node.kind] ?? []
  return (node.kind === 'literal' &&
      !(stringOf(found, node) ?? '').includes(':')) ||
    ARITHMETIC.includes(node.kind) ||
    PLAIN.some((local) => calls(found, node, local)) ||
    (outcomes.length > 0 &&
      outcomes.every((outcome) => plain(found, outcome)))
}

/**
 * The functions expanding a lexical name they are handed as a string against
 * the namespaces in scope where they are named, each as its namespace, its
 * local name, and the place of the argument holding the name.
 * @type {Array.<[string, string, number]>}
 */
const RESOLVING = [
  [FUNCTIONS, 'function-available', 0],
  [FUNCTIONS, 'element-available', 0],
  [FUNCTIONS, 'type-available', 0],
  [FUNCTIONS, 'system-property', 0],
  [FUNCTIONS, 'key', 0],
  [FUNCTIONS, 'format-number', 2],
  [FUNCTIONS, 'format-date', 3],
  [FUNCTIONS, 'format-time', 3],
  [FUNCTIONS, 'format-dateTime', 3],
  [FUNCTIONS, 'accumulator-before', 0],
  [FUNCTIONS, 'accumulator-after', 0],
  [SCHEMA, 'QName', 0],
]

/**
 * The arguments a node `called` keys hands its function: a static call's
 * own, the left of an arrow before those in its brackets, and none for a
 * named reference, which is handed them only where it is called.
 * @param {{node: Node, expression: string, pattern: boolean}} found - Record
 * @param {object} node - The node `called` keys the call at
 * @return {Array.<object>} - The nodes of the arguments, in order
 */
const handed = function(found, node) {
  return gathered(found, ['arrow'])
    .filter((arrow) => arrow.children[1] === node)
    .map((arrow) => [arrow.children[0]].concat(arrow.children.slice(2)))
    .concat([node.children])[0]
}

/**
 * Whether a node names outright a function no row of `RESOLVING` holds: a
 * `QName` call handed its namespace and a lexical name as two strings, and
 * no more, the local name being what follows any colon in the second.
 * @param {{node: Node, expression: string, pattern: boolean}} found - Record
 * @param {object} node - A node of its tree
 * @return {boolean} - True when the name it builds is known and resolves none
 */
const outright = function(found, node) {
  const strings = node.children.map((part) => stringOf(found, part))
  return calls(found, node, 'QName') && strings.length === 2 &&
    strings.every((string) => string !== null) &&
    !RESOLVING.some(([uri, local]) => uri === strings[0] &&
      local === strings[1].slice(strings[1].indexOf(':') + 1))
}

/**
 * Whether a record hands a function of `RESOLVING` a name it computes, which
 * no literal spells and which may hold a prefix, or names one by a reference
 * reading a name, or by a `function-lookup` not naming `outright` another
 * function, each bound to the namespaces in scope where it is named.
 * @param {{node: Node, expression: string, pattern: boolean}} found - Record
 * @return {boolean} - True when a name resolves against the namespaces in scope
 */
const resolving = function(found) {
  return called(found, parseOf(found)).some(({key, node}) =>
    (key.startsWith(`{${FUNCTIONS}}function-lookup#`) &&
      !handed(found, node).slice(0, 1)
        .some((name) => outright(found, name))) ||
    RESOLVING.some(([uri, local, at]) =>
      key.startsWith(`{${uri}}${local}#`) &&
        at < Number(key.slice(key.lastIndexOf('#') + 1)) &&
        handed(found, node).slice(at, at + 1).every((name) =>
          name.kind !== 'literal' && !plain(found, name))))
}

/**
 * Whether a record casts a name it computes to `xs:QName`, or asks whether it
 * is castable to one, which expands the name against the namespaces in scope.
 * A literal is read by the text scan, and a value `plain` names no prefix.
 * @param {{node: Node, expression: string, pattern: boolean}} found - Record
 * @return {boolean} - True when a cast resolves a name it computes
 */
const casting = function(found) {
  return gathered(found, ['cast', 'castable']).some((node) =>
    casts(found, node, 'QName') && node.children[0].kind !== 'literal' &&
      !plain(found, node.children[0]))
}

/**
 * The two spellings of the attribute giving `xsl:element` or `xsl:attribute`
 * the namespace of the name it computes, which no other element takes.
 * @type {Array.<string>}
 */
const NAMESPACES = ['namespace', '_namespace']

/**
 * The value templates of XSLT elements holding one lexical name, expanded at
 * run time against the namespaces in scope, each as the element's local name
 * and the attribute's: the name `xsl:element` and `xsl:attribute` compute,
 * the format and method of `xsl:result-document`, and an error code.
 * @type {Array.<[string, string]>}
 */
const NAMING = [
  ['element', 'name'],
  ['attribute', 'name'],
  ['result-document', 'format'],
  ['result-document', 'method'],
  ['message', 'error-code'],
  ['assert', 'error-code'],
]

/**
 * The value templates of XSLT elements holding a list of lexical names, each
 * expanded as `NAMING` says: the elements `xsl:result-document` serializes.
 * @type {Array.<[string, string]>}
 */
const LISTING = [
  ['result-document', 'cdata-section-elements'],
  ['result-document', 'suppress-indentation'],
]

/**
 * Whether a record stands in an attribute a row of the table names, in the
 * plain spelling or the shadow one overruling it.
 * @param {Array.<[string, string]>} table - `NAMING` or `LISTING`
 * @param {{node: Node}} found - Record
 * @return {boolean} - True when a row names its attribute
 */
const among = function(table, found) {
  const owner = found.node.ownerElement
  return table.some(([local, name]) =>
    found.node.nodeName.replace(/^_/, '') === name &&
      owner.namespaceURI === XSLT && owner.localName === local)
}

/**
 * Whether a record builds the prefix of a name a value template expands on an
 * element with no `namespace`: it stands before a colon, the first of a single
 * name or its own in a list, or its value may name a prefix, unless a colon
 * spelled before it in a single name fixes one, which the text scan reads.
 * @param {{node: Node, start: number, expression: string}} found - Record
 * @param {Map.<Node, Array.<object>>} records - The records of each node
 * @return {boolean} - True when the record decides a prefix at run time
 */
const naming = function(found, records) {
  let named = false
  if ((among(NAMING, found) || among(LISTING, found)) &&
    !NAMESPACES.some((name) => found.node.ownerElement.hasAttribute(name))) {
    const value = blanked(found.node, records)
    const colon = value.indexOf(':')
    const open = !plain(found, parseOf(found).tree)
    named = found.start < colon || (colon < 0 && open)
    if (among(LISTING, found)) {
      named = open || value.slice(found.start + found.expression.length)
        .split(GAPS)[0].includes(':')
    }
  }
  return named
}

/**
 * Whether the document reads at run time the namespaces it declares, so one
 * nothing spells may still resolve a name: an `xsl:evaluate` with no
 * `namespace-context`, which only a 3.0 processor runs whatever the version,
 * a record `evaluating`, `resolving`, `casting` or `naming`, or a `reflexive`
 * call beside one `inspecting` namespace nodes. One not parsing reads nothing.
 * @param {Document} xsl - The document to read
 * @param {Array.<Element>} elements - Every element of the document
 * @return {boolean} - True when the namespaces in scope are read
 */
const introspective = function(xsl, elements) {
  const records = expressionsOf(xsl).filter(isValid)
  const index = recordsOf(expressionsOf(xsl))
  return elements.some((element) => element.namespaceURI === XSLT &&
      element.localName === 'evaluate' &&
      !CONTEXTS.some((name) => element.hasAttribute(name))) ||
    records.some(evaluating) ||
    records.some(resolving) ||
    records.some(casting) ||
    records.some((found) => naming(found, index)) ||
    (records.some((found) => gathered(found, ['call'])
      .some((node) => reflexive(found, node))) && records.some(inspecting))
}

/**
 * The text where a reader resolves a qualified name against the namespaces
 * in scope: what a voiced element writes into the result, what an element
 * holding a root says around it, and what top-level data and a host keep
 * beside it say, as written (#1316, #1562).
 * @param {Array.<object>} founds - The records `expressionsOf` yields
 * @param {Array.<Element>} elements - Every element of the document
 * @param {Set.<Element>} owners - Each root and each element holding one
 * @param {Array.<Element>} data - A copy of each top-level data element
 * @return {Array.<string>} - Each text to scan
 */
const said = function(founds, elements, owners, data) {
  return spoken(recordsOf(founds), elements.filter((element) =>
    owners.has(element) || voiced(element)).concat(unfolded(data)))
}

/**
 * Lint the corpus for prefixes declared on a root `scopesOf` gives, or on an
 * element holding one (#1537), and used nowhere, each with the fix `deletion`
 * cuts unless the output carries what that element holds (#1174), and none
 * where the document is `introspective`. Where one stands is read the same
 * way (#594, #681).
 * @param {Array.<{file: string, content: string, xsl: Document,
 *  data: Array.<Element>, pruned: Array.<Element>}>} corpus - Parsed
 *  stylesheets
 * @param {Array.<string>} suppressions - Array of suppressed checks
 * @return {{name: string, severity: string, message: string, file: string,
 *  line: number, pos: number, fix: object}[]} - Defects found
 */
const lintByNamespace = function(corpus, suppressions = []) {
  logger.debug(`Namespace linting started`)
  const defects = []
  if (!suppressed(CHECK, suppressions)) {
    for (const {file, content, xsl, data, pruned} of corpus) {
      const elements = Array.from(xsl.getElementsByTagName('*'))
      const written = elements.concat(unfolded(data))
      const founds = expressionsOf(xsl)
      const owners = new Set(scopesOf(xsl).flatMap(lineageOf))
      const read = {
        ...readOf(founds, written),
        prose: said(founds, elements, owners, data),
      }
      const excluded = unfolded(pruned)
      let unused = elements.filter((element) => owners.has(element))
        .flatMap((owner) => Array.from(owner.attributes))
        .filter((attribute) =>
          idle(written, read, declared(attribute.name), excluded))
      if (unused.length > 0 && introspective(xsl, elements)) {
        unused = []
      }
      for (const attribute of unused) {
        const where = standsAt(attribute, content)
        const defect = {
          name: CHECK,
          severity: META.severity,
          message: META.message,
          file: file,
          line: where.line,
          pos: where.pos,
        }
        if (!carried(unfolded([attribute.ownerElement])) ||
          attribute.value === XSLT) {
          defect.fix = deletion(attribute, content)
        }
        defects.push(defect)
      }
    }
  }
  logger.debug(`Found ${defects.length} redundant namespace declarations`)
  return defects
}

module.exports = {
  lintByNamespace,
  names,
}
