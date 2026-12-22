/*
 * SPDX-FileCopyrightText: Copyright (c) 2025-2026 Max Trunnikov
 * SPDX-License-Identifier: MIT
 */

const {expressionsOf, whole} = require('../attributes')
const {called} = require('../calls')
const {metaOf, suppressed} = require('../checks')
const {deletion, standsAt} = require('../fixes')
const {carried, spelled} = require('../literals')
const {logger} = require('../logger')
const {calls, gathered, isValid, parseOf, stringOf} = require('../syntax')
const {NAMED, TOKENS} = require('../tokens')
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
 * The prefixes an element names bare. The spelling depends on what the element
 * is: on an XSLT element a prefix list stands unprefixed, while on a literal
 * result element it is `xsl:exclude-result-prefixes`, an unprefixed one there
 * being text bound for the result tree. `#default` and `#all` bind no prefix,
 * so they match nothing here.
 * @param {Element} element - The element to read
 * @return {Array.<string>} - The tokens its prefix lists hold
 */
const listed = function(element) {
  let names = LISTS
  if (element.namespaceURI === XSLT && element.localName === 'namespace-alias') {
    names = ALIASES
  }
  return names.flatMap((name) => spelled(element, name))
}

/**
 * What finds a prefix qualifying a name in a text: the prefix and its colon,
 * with no name character in front unless an axis ends there, so `tei:y` is no
 * use of `i` while `child::tei:y` is one of `tei`, and no second colon behind,
 * so an axis is no use of a prefix spelled like it (#999).
 * @param {string} prefix - Prefix to look for
 * @return {RegExp} - The pattern of its use
 */
const qualifying = function(prefix) {
  return new RegExp(
    `(?:(?<!${NAMED.source})|(?<=::))${prefix.replaceAll('.', '\\.')}:(?!:)`, 'u',
  )
}

/**
 * The kinds a qualified name is lexed as, a prefixed function standing
 * before its bracket being one of its own.
 * @type {Array.<string>}
 */
const NAMES = [TOKENS.NAME, TOKENS.USER_FUNCTION]

/**
 * The kinds holding a literal, whose text names a prefix as surely as a step
 * does in `function-available('ext:name')`, and is read as text for it.
 * @type {Array.<string>}
 */
const LITERALS = [TOKENS.STRING, TOKENS.UNCLOSED]

/**
 * Whether a token stream qualifies a name with a prefix: a name spelled with
 * it, a wildcard it opens (`tei:*`, lexed as three tokens), or a literal
 * holding it. The lexer decides where a name begins, so `last()-tei:x` uses
 * `tei` where a scan of the text reads the `-` as part of a name (#1041).
 * @param {Array.<{type: string, value: string}>} tokens - Lexed expression
 * @param {string} prefix - Prefix to look for
 * @param {RegExp} pattern - The pattern of its use in a text
 * @return {boolean} - True when the prefix is used
 */
const qualifies = function(tokens, prefix, pattern) {
  return tokens.some((token, index) =>
    (NAMES.includes(token.type) && token.value.startsWith(`${prefix}:`)) ||
    (token.type === TOKENS.NAME && token.value === prefix &&
      tokens[index + 1]?.type === TOKENS.COLON &&
      tokens[index + 2]?.type === TOKENS.MULTI) ||
    (LITERALS.includes(token.type) && pattern.test(token.value)),
  )
}

/**
 * A value with the expression of one record of it blanked to spaces, so what
 * stays is the text the author spelled around its braces.
 * @param {string} value - The value, or what earlier blanking left of it
 * @param {{start: number, expression: string}} found - A record of the value
 * @return {string} - The value with that expression blanked
 */
const blanked = function(value, found) {
  return [
    value.slice(0, found.start),
    ' '.repeat(found.expression.length),
    value.slice(found.start + found.expression.length),
  ].join('')
}

/**
 * What a document says outside its elements' names and prefix lists, read
 * once for every prefix it declares: the tokens of each expression it carries,
 * and each attribute value with those expressions blanked out of it — a
 * QName-valued `mode` or `as`, the text around a template's braces — which is
 * scanned as text, as every value was until #1041.
 * @param {Document} xsl - The document to read
 * @param {Array.<Element>} elements - Every element of the document
 * @return {{streams: Array.<Array>, texts: Array.<string>}} - What to scan
 */
const readOf = function(xsl, elements) {
  const records = new Map()
  for (const found of expressionsOf(xsl)) {
    records.set(found.node, (records.get(found.node) ?? []).concat([found]))
  }
  return {
    streams: expressionsOf(xsl).map((found) => parseOf(found).tokens),
    texts: elements.flatMap((element) => Array.from(element.attributes))
      .filter((attribute) =>
        !declared(attribute.name) && attribute.name !== 'xmlns')
      .map((attribute) => (records.get(attribute) ?? []).reduce(
        (value, found) => blanked(value, found), attribute.value,
      )),
  }
}

/**
 * Whether a prefix is used anywhere in the document — by an element name, an
 * attribute name, a qualified name inside an expression or a literal it
 * holds, the text of a value no expression covers, or a prefix list naming
 * it; a namespace declaration itself is not usage.
 * @param {Array.<Element>} elements - Every element of the document
 * @param {{streams: Array.<Array>, texts: Array.<string>}} read - What the
 *  document says, as {@link readOf} reads it
 * @param {string} prefix - Prefix to look for
 * @return {boolean} - True when the prefix is used
 */
const used = function(elements, read, prefix) {
  const qualifier = `${prefix}:`
  const pattern = qualifying(prefix)
  return elements.some((element) =>
    element.nodeName.startsWith(qualifier) ||
      listed(element).includes(prefix) ||
      Array.from(element.attributes).some(
        (attribute) =>
          !declared(attribute.name) && attribute.name.startsWith(qualifier),
      ),
  ) || read.texts.some((text) => pattern.test(text)) ||
    read.streams.some((tokens) => qualifies(tokens, prefix, pattern))
}

/**
 * Whether a declaration binds a prefix nothing in the document uses, `xml`
 * being bound whether declared or not.
 * @param {Array.<Element>} elements - Every element of the document
 * @param {{streams: Array.<Array>, texts: Array.<string>}} read - What the
 *  document says, as {@link readOf} reads it
 * @param {?string} prefix - The prefix it binds, or null for no declaration
 * @return {boolean} - True when the declaration names nothing
 */
const idle = function(elements, read, prefix) {
  return prefix !== null && prefix !== 'xml' && !used(elements, read, prefix)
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
 * the `namespace::` axis does.
 * @type {Array.<string>}
 */
const INSPECTING = ['in-scope-prefixes', 'namespace-uri-for-prefix']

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
 * The two spellings of the attribute giving `xsl:element` or `xsl:attribute`
 * the namespace of the name it computes.
 * @type {Array.<string>}
 */
const NAMESPACES = ['namespace', '_namespace']

/**
 * The two spellings of the attribute giving `xsl:element` or `xsl:attribute`
 * the name it computes, a shadow overruling the plain one beside it.
 * @type {Array.<string>}
 */
const LABELS = ['name', '_name']

/**
 * Whether a record builds the prefix of a name that an `xsl:element` or
 * `xsl:attribute` with no `namespace` resolves against the namespaces in
 * scope: it stands before the first colon the name spells, or, the name
 * spelling none, its value may name a prefix. A colon spelled before every
 * expression fixes the prefix, which the text scan already reads.
 * @param {{node: Node, start: number, expression: string}} found - Record
 * @param {Array.<object>} records - Every record of the document
 * @return {boolean} - True when the record decides a prefix at run time
 */
const naming = function(found, records) {
  const owner = found.node.ownerElement
  let named = false
  if (LABELS.includes(found.node.nodeName) && owner.namespaceURI === XSLT &&
    ['element', 'attribute'].includes(owner.localName) &&
    !NAMESPACES.some((name) => owner.hasAttribute(name))) {
    const colon = records.filter((other) => other.node === found.node)
      .reduce((value, other) => blanked(value, other), found.node.value)
      .indexOf(':')
    named = found.start < colon ||
      (colon < 0 && !plain(found, parseOf(found).tree))
  }
  return named
}

/**
 * Whether the document reads at run time the namespaces it declares, so one
 * nothing spells may still resolve a name: an `xsl:evaluate` with no
 * `namespace-context`, which only a 3.0 processor runs whatever the version,
 * a record `evaluating` or `naming` holds for, or a `reflexive` call beside
 * one `inspecting` namespace nodes. A record that does not parse reads nothing.
 * @param {Document} xsl - The document to read
 * @param {Array.<Element>} elements - Every element of the document
 * @return {boolean} - True when the namespaces in scope are read
 */
const introspective = function(xsl, elements) {
  const records = expressionsOf(xsl).filter(isValid)
  return elements.some((element) => element.namespaceURI === XSLT &&
      element.localName === 'evaluate' &&
      !CONTEXTS.some((name) => element.hasAttribute(name))) ||
    records.some(evaluating) ||
    records.some((found) => naming(found, expressionsOf(xsl))) ||
    (records.some((found) => gathered(found, ['call'])
      .some((node) => reflexive(found, node))) && records.some(inspecting))
}

/**
 * Lint the corpus for prefixes the stylesheet declares and uses nowhere, each
 * with the fix that deletes it unless the output carries it (#1174), and none
 * where the document is `introspective`. The span to cut is read by
 * `deletion`, so either delimiter and any gap around the `=` is deleted rather
 * than declined (#594); where it stands is read the same way (#681).
 * @param {Array.<{file: string, content: string, xsl: Document}>} corpus -
 *  Parsed stylesheets
 * @param {Array.<string>} suppressions - Array of suppressed checks
 * @return {{name: string, severity: string, message: string, file: string,
 *  line: number, pos: number, fix: object}[]} - Defects found
 */
const lintByNamespace = function(corpus, suppressions = []) {
  logger.debug(`Namespace linting started`)
  const defects = []
  if (!suppressed(CHECK, suppressions)) {
    for (const {file, content, xsl} of corpus) {
      const elements = Array.from(xsl.getElementsByTagName('*'))
      const read = readOf(xsl, elements)
      const output = carried(elements)
      let unused = Array.from(xsl.documentElement.attributes)
        .filter((attribute) => idle(elements, read, declared(attribute.name)))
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
        if (!output || attribute.value === XSLT) {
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
