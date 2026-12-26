/*
 * SPDX-FileCopyrightText: Copyright (c) 2025-2026 Max Trunnikov
 * SPDX-License-Identifier: MIT
 */

const {expressionsOf} = require('../attributes')
const {metaOf, suppressed} = require('../checks')
const {standsAt, substitution} = require('../fixes')
const {
  audible, blanked, extensionsOf, lineageOf, literal, named, qualifies,
  qualifying, quoted, readOf, recordsOf, scopesOf, spoken, unfolded, withheld,
} = require('../literals')
const {logger} = require('../logger')
const {gathered, isValid, variableOf} = require('../syntax')

/**
 * Name of the check this linter owns.
 * @type {string}
 */
const CHECK = 'leaking-result-namespace'

/**
 * The XSLT namespace, whose elements are instructions rather than results.
 * @type {string}
 */
const XSLT = 'http://www.w3.org/1999/XSL/Transform'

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
 * one (`xmlns:foo` binds `foo`, a plain attribute binds nothing).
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
 * The prefix part of a qualified name, or null when it carries none.
 * @param {string} name - Qualified name
 * @return {?string} - The prefix, or null
 */
const prefixOf = function(name) {
  let prefix = null
  if (name.includes(':')) {
    prefix = name.slice(0, name.indexOf(':'))
  }
  return prefix
}

/**
 * The prefixes that genuinely appear in the serialized output — a literal
 * result element's own prefix, a prefix on one of its attributes, or the
 * static name of an `xsl:element`/`xsl:attribute` — so excluding them would
 * be wrong.
 * @param {Array.<Element>} elements - Every element of the document
 * @return {Set.<string>} - Prefixes present in the result
 */
const outputs = function(elements) {
  const set = new Set()
  for (const element of elements) {
    if (literal(element)) {
      set.add(element.prefix)
      for (const attribute of Array.from(element.attributes)) {
        if (!attribute.name.startsWith('xmlns')) {
          set.add(prefixOf(attribute.name))
        }
      }
    } else if (element.namespaceURI === XSLT &&
      (element.localName === 'element' || element.localName === 'attribute')) {
      const name = element.getAttribute('name')
      if (name && !name.includes('{')) {
        set.add(prefixOf(name))
      }
    }
  }
  return set
}

/**
 * The prefixes declared on an element or an ancestor, the ones a name it
 * spells may carry.
 * @param {Element} element - Element to read
 * @return {Array.<string>} - Each prefix in scope, a rebound one repeated
 */
const scopeOf = function(element) {
  return lineageOf(element).flatMap((node) => Array.from(node.attributes))
    .map((attribute) => declared(attribute.name)).filter(Boolean)
}

/**
 * The instructions whose `select` writes what it selects into the result.
 * @type {Array.<string>}
 */
const WRITING = [
  'value-of', 'copy-of', 'sequence', 'attribute', 'apply-templates', 'copy',
  'perform-sort', 'on-empty', 'on-non-empty', 'try', 'catch',
]

/**
 * The instructions binding a name to the value their content builds.
 * @type {Array.<string>}
 */
const BINDINGS = ['variable', 'param', 'with-param']

/**
 * The names of the variables an expression writes into the result: one a
 * `WRITING` instruction selects, or a value template in text or in an
 * attribute of a literal result element holds, wherever in it they stand.
 * @param {Array.<object>} founds - Every expression of the document
 * @return {Set.<string>} - The names written
 */
const emitted = function(founds) {
  return new Set(founds.filter((found) => isValid(found) &&
    (found.node.nodeType !== found.node.ATTRIBUTE_NODE ||
      literal(found.node.ownerElement) ||
      (found.node.ownerElement.namespaceURI === XSLT &&
        WRITING.includes(found.node.ownerElement.localName) &&
        found.node.name === 'select')))
    .flatMap((found) => gathered(found, ['variable'])
      .map((node) => variableOf(found, node))))
}

/**
 * The instruction `BINDINGS` names nearest an element or the element itself,
 * or the document where none holds it.
 * @param {Element} element - The element holding the text
 * @return {Node} - The binding, or the document
 */
const bindingOf = function(element) {
  let binding = element
  while (binding.nodeType === binding.ELEMENT_NODE &&
    !(binding.namespaceURI === XSLT && BINDINGS.includes(binding.localName))) {
    binding = binding.parentNode
  }
  return binding
}

/**
 * Whether the text an element holds reaches the result: it stands in no
 * instruction `BINDINGS` names, or in one whose name an expression writes, so
 * a variable compared and never written writes none of its text (#1577).
 * @param {Element} element - The element holding the text
 * @param {Set.<string>} names - The names `emitted` gives
 * @return {boolean} - True when its text may reach the result
 */
const heard = function(element, names) {
  const binding = bindingOf(element)
  return binding.nodeType !== binding.ELEMENT_NODE ||
    names.has(binding.getAttribute('name'))
}

/**
 * The namespace URIs of each prefix in scope at an element that `named` finds
 * in a text it holds; a text with no colon names none.
 * @param {Element} element - The element holding the texts
 * @param {Array.<string>} texts - The texts, expressions blanked out
 * @return {Array.<string>} - The URIs they spell
 */
const spelt = function(element, texts) {
  return texts.filter((text) => text.includes(':')).flatMap((text) =>
    scopeOf(element).filter((prefix) => named(prefix).test(text))
      .map((prefix) => element.lookupNamespaceURI(prefix)))
}

/**
 * The namespace URIs the result spells beyond the names `outputs` reads, in
 * the values of each literal result element's own attributes and the text
 * `spoken` reads where it is `heard`, expressions blanked out, each prefix
 * resolved where it stands (#1569, #1577). So `type="tei:p"` or
 * `<xsl:if>tei:p</xsl:if>` writes the URI of `tei`.
 * @param {Array.<object>} founds - Every expression of the document
 * @param {Array.<Element>} elements - Every element of the document
 * @return {Set.<string>} - The URIs the result needs bound
 */
const written = function(founds, elements) {
  const records = recordsOf(founds)
  const names = emitted(founds)
  return new Set(audible(elements).flatMap((element) => spelt(element,
    Array.from(element.attributes).filter((attribute) => literal(element) &&
      attribute.namespaceURI !== XSLT && !attribute.name.startsWith('xmlns'))
      .map((attribute) => blanked(attribute, records))
      .concat(spoken(records,
        [element].filter((held) => heard(held, names)))))))
}

/**
 * The namespace URIs any text a root holds spells, `heard` or not, or a string
 * literal of an expression in it: a variable's text may reach the result
 * through another variable or a loop no scan follows, and a literal through
 * any select, so excluding one of them is no fix to offer (#1577).
 * @param {Element} root - The stylesheet root
 * @param {Document} xsl - The document it stands in
 * @return {Set.<string>} - The URIs its text may write
 */
const hedged = function(root, xsl) {
  const founds = expressionsOf(xsl)
  const records = recordsOf(founds)
  const elements = audible(unfolded([root]))
  const held = new Set(elements)
  return new Set(elements.flatMap((element) =>
    spelt(element, spoken(records, [element])))
    .concat(founds.map((found) => [found.node.ownerElement ??
      found.node.parentNode, found])
      .filter(([element]) => held.has(element))
      .flatMap(([element, found]) => spelt(element, quoted(found)))))
}

/**
 * Whether a prefix is used anywhere in the document — by an element name, an
 * attribute name, a qualified name inside an expression or a literal it
 * holds, or the text of a value no expression covers — so that a prefix used
 * nowhere, `i` beside `tei:p` among them, is left to the redundant-declaration
 * check, not flagged here (#1462).
 * @param {Array.<Element>} elements - Every element of the document
 * @param {{streams: Array.<Array>, texts: Array.<string>}} read - What the
 *  document says, as {@link readOf} reads it
 * @param {string} prefix - Prefix to look for
 * @return {boolean} - True when the prefix is used
 */
const used = function(elements, read, prefix) {
  const pattern = qualifying(prefix)
  return elements.some((element) => element.prefix === prefix ||
    Array.from(element.attributes).some((attribute) =>
      attribute.prefix === prefix)) ||
    read.texts.some((text) => pattern.test(text)) ||
    read.streams.some((tokens) => qualifies(tokens, prefix, pattern))
}

/**
 * Whether the stylesheet serializes as text, where no namespace ever appears,
 * so nothing can leak.
 * @param {Array.<Element>} elements - Every element of the document
 * @return {boolean} - True when the default output method is text
 */
const textual = function(elements) {
  return elements.some(
    (element) =>
      element.namespaceURI === XSLT &&
      element.localName === 'output' &&
      !element.getAttribute('name') &&
      element.getAttribute('method') === 'text',
  )
}

/**
 * The name a root excludes prefixes under: the plain one on an XSLT root, and
 * the one in the XSLT namespace on a simplified stylesheet, whose plain
 * namesake is a result attribute like any other — spelled with whichever
 * prefix the document binds, or empty where it binds none (#1040).
 * @param {Element} root - The stylesheet root
 * @return {string} - The qualified name, or an empty string
 */
const spelling = function(root) {
  let name = 'exclude-result-prefixes'
  if (root.namespaceURI !== XSLT) {
    name = ''
    const prefix = root.lookupPrefix(XSLT)
    if (prefix) {
      name = `${prefix}:exclude-result-prefixes`
    }
  }
  return name
}

/**
 * The attribute a root lists prefixes in under a name, in the namespace
 * `spelling` forks on, or null where it lists none: the excluded prefixes
 * (#1040) and the extension ones alike (#1086).
 * @param {Element} root - The stylesheet root
 * @param {string} name - The local name of the attribute
 * @return {?Node} - The attribute, or null
 */
const prefixes = function(root, name) {
  let attribute = root.getAttributeNode(name)
  if (root.namespaceURI !== XSLT) {
    attribute = root.getAttributeNodeNS(XSLT, name)
  }
  return attribute
}

/**
 * The fix that stops a prefix leaking by adding it to the root's excluded
 * prefixes — appended to the existing attribute, or a new one inserted after
 * the element name. It changes the serialized output, which is why the check
 * declares it a suggestion. Only offered when a single prefix leaks, since
 * several would each edit the one shared attribute and collide.
 * @param {Element} root - The stylesheet root
 * @param {string} prefix - The leaking prefix to exclude
 * @param {string} content - Raw source text of the file it stands in
 * @return {{line: number, col: number, value: string,
 *  replacement: string}} - The fix
 */
const exclusion = function(root, prefix, content) {
  const attribute = prefixes(root, 'exclude-result-prefixes')
  let fix = {
    line: root.lineNumber,
    col: root.columnNumber + root.nodeName.length + 1,
    value: '',
    replacement: ` ${spelling(root)}="${prefix}"`,
  }
  if (attribute) {
    fix = substitution(attribute, `${attribute.value} ${prefix}`, content)
  }
  return fix
}

/**
 * The declarations in scope at a root leaking into what it writes, on the root
 * or a host, the one nearest the root binding its prefix (#1537). One leaks
 * when it binds no XSLT URI (#1075), a literal result element copies its URI
 * unexcluded (#1561), no written text names a prefix bound to it (#1569), and
 * it is no extension prefix, absent from the result, yet used in the document.
 * @param {Element} root - The stylesheet root
 * @param {Document} xsl - The document it stands in
 * @param {Array.<Element>} data - A copy of each top-level data element
 * @return {Array.<Node>} - Each leaking declaration
 */
const leakingAt = function(root, xsl, data) {
  const elements = unfolded([root])
  const copying = elements.filter((element) => literal(element) &&
    !withheld(element))
  let leaking = []
  if (!textual(elements) && copying.length > 0) {
    const extension = extensionsOf(elements)
    const output = outputs(elements)
    const founds = expressionsOf(xsl)
    const texts = written(founds, elements)
    const scanned = Array.from(xsl.getElementsByTagName('*'))
      .concat(unfolded(data))
    const read = readOf(founds, scanned)
    const lineage = lineageOf(root)
    leaking = lineage.flatMap((node, index) => Array.from(node.attributes)
      .filter((attribute) => lineage.slice(index + 1)
        .every((inner) => !inner.hasAttribute(attribute.name))))
      .filter((attribute) => {
        const prefix = declared(attribute.name)
        return prefix && prefix !== 'xml' && attribute.value !== XSLT &&
          !extension.has(prefix) && !output.has(prefix) &&
          copying.some((element) => !withheld(element, attribute.value)) &&
          !texts.has(attribute.value) &&
          used(scanned, read, prefix)
      })
  }
  return leaking
}

/**
 * Lint the corpus for prefixes declared on a stylesheet, used only in its
 * logic, and copied into the output by a literal result element, each root
 * `scopesOf` gives judged apart (#1531, #1537). The fix excludes a prefix on
 * the one root it leaks into, where no other leaks and no binding's text may
 * spell it (#1577). Where it stands is asked of `standsAt` (#681).
 * @param {Array.<{file: string, content: string, xsl: Document,
 *  data: Array.<Element>}>} corpus - Parsed stylesheets
 * @param {Array.<string>} suppressions - Array of suppressed checks
 * @return {{name: string, severity: string, message: string, file: string,
 *  line: number, pos: number}[]} - Defects found
 */
const lintByResultNamespace = function(corpus, suppressions = []) {
  logger.debug(`Result-namespace linting started`)
  let defects = []
  if (!suppressed(CHECK, suppressions)) {
    for (const {file, content, xsl, data} of corpus) {
      const into = new Map()
      for (const root of scopesOf(xsl)) {
        for (const attribute of leakingAt(root, xsl, data)) {
          into.set(attribute, (into.get(attribute) ?? []).concat([root]))
        }
      }
      const leaked = Array.from(into.values())
      defects = defects.concat(Array.from(into).map(([attribute, roots]) => {
        const where = standsAt(attribute, content)
        const alone = roots.length === 1 &&
          leaked.filter((held) => held.includes(roots[0])).length === 1
        return {
          name: CHECK,
          severity: META.severity,
          message: META.message,
          file: file,
          line: where.line,
          pos: where.pos,
          ...(alone && spelling(roots[0]) &&
            !hedged(roots[0], xsl).has(attribute.value) &&
            {fix: exclusion(roots[0], declared(attribute.name), content)}),
        }
      }).sort((one, other) => one.line - other.line || one.pos - other.pos))
    }
  }
  logger.debug(`Found ${defects.length} leaking result namespaces`)
  return defects
}

module.exports = {
  lintByResultNamespace,
  names,
}
