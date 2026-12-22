/*
 * SPDX-FileCopyrightText: Copyright (c) 2025-2026 Max Trunnikov
 * SPDX-License-Identifier: MIT
 */

const {expressionsOf} = require('../attributes')
const {metaOf, suppressed} = require('../checks')
const {standsAt, substitution} = require('../fixes')
const {extensionsOf, literal, qualifies, qualifying} = require('../literals')
const {logger} = require('../logger')
const {parseOf} = require('../syntax')
const {GAPS} = require('../tokens')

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
 * The node kinds holding text the result receives: a text node and a CDATA
 * section.
 * @type {Array.<number>}
 */
const TEXTS = [3, 4]

/**
 * The instructions whose own text the result receives as written, beside a
 * literal result element: an `xsl:text`, and the content of an `xsl:element`
 * or an `xsl:attribute`.
 * @type {Array.<string>}
 */
const VOICED = ['text', 'element', 'attribute']

/**
 * The instructions whose content never reaches the result as markup: a message
 * goes to the processor, an assertion's to the error it raises, and a comment
 * or a processing instruction holds text no namespace binds.
 * @type {Array.<string>}
 */
const MUTED = ['message', 'assert', 'comment', 'processing-instruction']

/**
 * Whether an element's own text and values reach the result as written: a
 * literal result element or an instruction `VOICED` names, inside no
 * instruction `MUTED` names.
 * @param {Element} element - Element to test
 * @return {boolean} - True when what it says reaches the result
 */
const voiced = function(element) {
  let heard = literal(element) ||
    (element.namespaceURI === XSLT && VOICED.includes(element.localName))
  for (let node = element; heard && node.nodeType === node.ELEMENT_NODE;
    node = node.parentNode) {
    heard = !(node.namespaceURI === XSLT && MUTED.includes(node.localName))
  }
  return heard
}

/**
 * What finds a prefix qualifying a name in a text the result receives: a use
 * `qualifying` finds, followed by the first character of a name or the `*` of
 * an aliased wildcard, so neither `{x: 0}` in a script nor `Form f: fill in`
 * spells a prefix.
 * @param {string} prefix - Prefix to look for
 * @return {RegExp} - The pattern of its use
 */
const named = function(prefix) {
  return new RegExp(`${qualifying(prefix).source}(?=[\\p{L}\\p{Nl}_*])`, 'u')
}

/**
 * Each node of a document mapped to the expression records it carries.
 * @param {Document} xsl - The document to read
 * @return {Map.<Node, Array.<object>>} - The records of each node
 */
const recordsOf = function(xsl) {
  const records = new Map()
  for (const found of expressionsOf(xsl)) {
    records.set(found.node, (records.get(found.node) ?? []).concat([found]))
  }
  return records
}

/**
 * The value of a node with the expressions it carries blanked out, leaving
 * the text around them: the `tei:` of `mode="tei:toc"`, none of `{tei:p}`.
 * @param {Node} node - An attribute, a text node or a CDATA section
 * @param {Map.<Node, Array.<object>>} records - The records of each node
 * @return {string} - Its value with no expression left in it
 */
const blanked = function(node, records) {
  return (records.get(node) ?? []).reduce(
    (value, found) => [
      value.slice(0, found.start),
      ' '.repeat(found.expression.length),
      value.slice(found.start + found.expression.length),
    ].join(''),
    node.nodeValue,
  )
}

/**
 * What the result spells beyond the names `outputs` reads: the values of each
 * voiced literal result element's own attributes and the text each voiced
 * element holds, with the expressions they carry blanked out. So
 * `type="tei:para"` writes its prefix into the output, `{xs:string(.)}` not.
 * @param {Map.<Node, Array.<object>>} records - The records of each node
 * @param {Array.<Element>} elements - Every element of the document
 * @return {Array.<string>} - The texts the result receives
 */
const written = function(records, elements) {
  return elements.filter((element) => voiced(element)).flatMap((element) =>
    Array.from(element.attributes).filter((attribute) => literal(element) &&
      attribute.namespaceURI !== XSLT && !attribute.name.startsWith('xmlns'))
      .concat(Array.from(element.childNodes)
        .filter((node) => TEXTS.includes(node.nodeType))),
  ).map((node) => blanked(node, records))
}

/**
 * What a document says, read once for every prefix it declares: the tokens of
 * each expression, a text value template's among them, and each attribute
 * value with its expressions blanked out, a QName-valued `mode` among them.
 * @param {Document} xsl - The document to read
 * @param {Map.<Node, Array.<object>>} records - The records of each node
 * @param {Array.<Element>} elements - Every element of the document
 * @return {{streams: Array.<Array>, texts: Array.<string>}} - What to scan
 */
const readOf = function(xsl, records, elements) {
  return {
    streams: expressionsOf(xsl).map((found) => parseOf(found).tokens),
    texts: elements.flatMap((element) => Array.from(element.attributes))
      .filter((attribute) => !attribute.name.startsWith('xmlns'))
      .map((attribute) => blanked(attribute, records)),
  }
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
 * Lint the corpus for prefixes declared on the stylesheet, used only in its
 * logic, and copied into the output by a literal result element. A prefix
 * leaks when it binds no XSLT URI (#1075), is not excluded (nor `#all`), is no
 * extension prefix, is absent from the result, yet is used somewhere.
 * Where it stands is asked of the source, by `standsAt` (#681).
 * @param {Array.<{file: string, content: string, xsl: Document}>} corpus -
 *  Parsed stylesheets
 * @param {Array.<string>} suppressions - Array of suppressed checks
 * @return {{name: string, severity: string, message: string, file: string,
 *  line: number, pos: number}[]} - Defects found
 */
const lintByResultNamespace = function(corpus, suppressions = []) {
  logger.debug(`Result-namespace linting started`)
  const defects = []
  if (!suppressed(CHECK, suppressions)) {
    for (const {file, content, xsl} of corpus) {
      const root = xsl.documentElement
      const elements = Array.from(xsl.getElementsByTagName('*'))
      const extension = extensionsOf(elements)
      const excluded = new Set(
        (prefixes(root, 'exclude-result-prefixes')?.value ?? '').split(GAPS),
      )
      const leaks = !excluded.has('#all') &&
        !textual(elements) &&
        elements.some((element) => literal(element))
      let leaking = []
      if (leaks) {
        const output = outputs(elements)
        const records = recordsOf(xsl)
        const texts = written(records, elements)
        const read = readOf(xsl, records, elements)
        leaking = Array.from(root.attributes).filter((attribute) => {
          const prefix = declared(attribute.name)
          return prefix && prefix !== 'xml' && attribute.value !== XSLT &&
            !excluded.has(prefix) && !extension.has(prefix) &&
            !output.has(prefix) &&
            !texts.some((text) => named(prefix).test(text)) &&
            used(elements, read, prefix)
        })
      }
      for (const attribute of leaking) {
        const where = standsAt(attribute, content)
        defects.push({
          name: CHECK,
          severity: META.severity,
          message: META.message,
          file: file,
          line: where.line,
          pos: where.pos,
          ...(leaking.length === 1 && spelling(root) &&
            {fix: exclusion(root, declared(attribute.name), content)}),
        })
      }
    }
  }
  logger.debug(`Found ${defects.length} leaking result namespaces`)
  return defects
}

module.exports = {
  lintByResultNamespace,
  names,
}
