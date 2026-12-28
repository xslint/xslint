/*
 * SPDX-FileCopyrightText: Copyright (c) 2025-2026 Max Trunnikov
 * SPDX-License-Identifier: MIT
 */

const {twinned, xml} = require('../helpers')
const {excluded} = require('../conditions')
const {PROXY, documentary, rootsOf} = require('../literals')
const {XSLT} = require('../xsl-version')
const {kinds} = require('../resources/checks.json')
const {logger} = require('../logger')

/**
 * Name of the check this validator owns.
 * @type {string}
 */
const CHECK = 'malformed-stylesheet'

/**
 * Defect metadata of the check: the message for a syntax fault, and the one
 * for a prefix nothing binds, which no amount of fixing syntax repairs (#1019).
 * @type {{severity: string, message: string, namespace: string}}
 */
const META = kinds.validation[CHECK]

/**
 * Names of the checks this validator owns.
 * @type {Array.<string>}
 */
const names = [CHECK]

/**
 * The namespace every namespace declaration stands in.
 * @type {string}
 */
const XMLNS = 'http://www.w3.org/2000/xmlns/'

/**
 * The attributes the static phase reads on an element of top-level data: an
 * XSLT one spells them plain, any other in the XSLT namespace, where Saxon
 * reads no shadow (#1306).
 * @type {Array.<string>}
 */
const STATIC = ['use-when', 'version']

/**
 * Whether an attribute of a non-XSLT element of data stays: a namespace
 * declaration, or one the static phase reads.
 * @param {Node} attribute - An attribute of a non-XSLT element of data
 * @return {boolean} - True when a processor reads it
 */
const read = function(attribute) {
  return attribute.namespaceURI === XMLNS ||
    (attribute.namespaceURI === XSLT && STATIC.includes(attribute.localName))
}

/**
 * The one of `STATIC` whose shadow the static phase reads on an XSLT element
 * of data, overruling the plain one; it validates a plain `version` alone,
 * and of a `_version` evaluates only the braces (#1316).
 * @type {string}
 */
const SHADOWED = 'use-when'

/**
 * The namespace and the name an attribute of an XSLT element of data takes on
 * the element standing in for it: a namespace declaration or a shadow with
 * braces as it is, the static phase reading its braces, and one of `STATIC`
 * or the shadow of `SHADOWED` in the XSLT namespace; none for any other, nor
 * for a plain `SHADOWED` its shadow overrules.
 * @param {Node} attribute - An attribute of an XSLT element of data
 * @return {Array.<Array.<string>>} - The namespace and name, if it is carried
 */
const carried = function(attribute) {
  const element = attribute.ownerElement
  const name = attribute.nodeName
  const plain = name.replace(/^_/u, '')
  let kept = []
  if (attribute.namespaceURI === XMLNS ||
    (name.startsWith('_') && attribute.value.includes('{'))) {
    kept = [[attribute.namespaceURI, name]]
  } else if (name === `_${SHADOWED}` || (STATIC.includes(name) &&
    !(name === SHADOWED && element.hasAttribute(`_${SHADOWED}`)))) {
    kept = [[XSLT, [element.prefix, plain].filter(Boolean).join(':')]]
  }
  return kept
}

/**
 * Put in place of an XSLT element of data an element no check selecting an
 * XSLT one judges, holding its children and what it `carried`, each where the
 * source spells it (#1316).
 * @param {Element} element - An XSLT element of top-level data
 * @return {Element} - What stands in for it
 */
const proxied = function(element) {
  const proxy = twinned(
    element.ownerDocument.createElementNS(PROXY, element.localName), element,
  )
  for (const attribute of Array.from(element.attributes)) {
    for (const [namespace, name] of carried(attribute)) {
      proxy.setAttributeNS(namespace, name, attribute.value)
      twinned(
        proxy.getAttributeNodeNS(namespace, name.replace(/^.*:/u, '')),
        attribute,
      )
    }
  }
  while (element.firstChild) {
    proxy.appendChild(element.firstChild)
  }
  element.parentNode.replaceChild(proxy, element)
  return proxy
}

/**
 * Hollow an element of `topsOf` or `hostedOf` to what the static phase reads
 * on it: it and its elements keep their namespace declarations and `STATIC`
 * attributes, each XSLT one is `proxied`, the top too (#1531), and a stand-in
 * below it carrying nothing goes (#1316).
 * @param {Element} top - A top element of data
 */
const hollowed = function(top) {
  let start = top
  if (top.namespaceURI === XSLT) {
    start = proxied(top)
  }
  const pending = [start]
  while (pending.length) {
    const element = pending.pop()
    for (const attribute of Array.from(element.attributes)) {
      if (element.namespaceURI !== PROXY && !read(attribute)) {
        element.removeAttributeNode(attribute)
      }
    }
    for (const child of Array.from(element.childNodes)) {
      const kind = child.nodeType
      if ([child.TEXT_NODE, child.CDATA_SECTION_NODE].includes(kind)) {
        element.removeChild(child)
      } else if (child.nodeType === child.ELEMENT_NODE &&
        child.namespaceURI === XSLT) {
        pending.push(proxied(child))
      } else if (child.nodeType === child.ELEMENT_NODE) {
        pending.push(child)
      }
    }
  }
  for (const proxy of
    Array.from(start.getElementsByTagNameNS(PROXY, '*')).reverse()) {
    if (proxy.attributes.length === 0 && !proxy.getElementsByTagName('*')[0]) {
      proxy.parentNode.removeChild(proxy)
    }
  }
}

/**
 * The elements a processor reads as data from the top: each non-XSLT child of
 * a root, and the inline schema of an `xsl:import-schema`, which goes to a
 * schema processor; an XSLT element misplaced beside it stays code (#1477).
 * @param {Element} root - The root of a stylesheet
 * @return {Array.<Element>} - Each top element of data
 */
const topsOf = function(root) {
  const children = Array.from(root.childNodes)
  return children
    .concat(children.filter((child) => child.namespaceURI === XSLT &&
      child.localName === 'import-schema')
      .flatMap((schema) => Array.from(schema.childNodes))
      .filter((child) => child.namespaceURI !== XSLT))
    .filter((child) => child.nodeType === 1 && documentary(child))
}

/**
 * The elements a host keeps beside its embedded stylesheets: each child of an
 * element holding a root that is no root and holds none, which no processor
 * compiles (#1531). A document rooted at a stylesheet has none.
 * @param {Document} xsl - The parsed document
 * @return {Array.<Element>} - Each top element of what the host holds
 */
const hostedOf = function(xsl) {
  const roots = rootsOf(xsl)
  const holding = new Set()
  for (const root of roots) {
    for (let node = root.parentNode; node.nodeType === node.ELEMENT_NODE;
      node = node.parentNode) {
      holding.add(node)
    }
  }
  return Array.from(holding).flatMap((node) => Array.from(node.childNodes))
    .filter((child) => child.nodeType === child.ELEMENT_NODE &&
      !holding.has(child) && !roots.includes(child))
}

/**
 * The document as a processor compiles it: every element `excluded` answers
 * for goes with all it holds, handed on as written for the prefixes the parser
 * binds (#1499); each one of `topsOf` and `hostedOf` is `hollowed`, handed on
 * as written for the checks reading the prefixes a document spells. The walk
 * removes nothing until it ends.
 * @param {Document} xsl - The parsed stylesheet
 * @return {{xsl: Document, data: Array.<Element>, pruned: Array.<Element>}} -
 *  The same document, pruned, a copy of each one hollowed as written,
 *  and each element it lost, as written
 */
const compiled = function(xsl) {
  const pending = [xsl.documentElement]
  const doomed = []
  while (pending.length) {
    const element = pending.pop()
    if (element !== xsl.documentElement && excluded(element)) {
      doomed.push(element)
    } else {
      for (const child of Array.from(element.childNodes)) {
        if (child.nodeType === 1) {
          pending.push(child)
        }
      }
    }
  }
  for (const element of doomed) {
    element.parentNode.removeChild(element)
  }
  const tops = rootsOf(xsl).flatMap((root) => topsOf(root))
    .concat(hostedOf(xsl))
  const data = tops.map((top) => top.cloneNode(true))
  tops.forEach(hollowed)
  return {xsl: xsl, data: data, pruned: doomed}
}

/**
 * Build the corpus from raw stylesheet sources, validating that each one is
 * well-formed XML. A source that does not parse is reported as a defect where
 * the parser met its fault, and left out of the corpus, so the validators and
 * linters that follow run only over the stylesheets that parse, each as a
 * processor compiles it, each with its top-level data as written.
 * @param {Array.<{file: string, content: string, subsets: Map,
 *  absent: Set}>} sources - Raw stylesheets, each with the external subsets
 *  its entities name and the hrefs no file stands behind
 * @param {Array.<string>} suppressions - Array of suppressed checks
 * @return {{corpus: Array.<{file: string, content: string, xsl: Document,
 *  data: Array.<Element>, pruned: Array.<Element>, absent: Set}>,
 *  defects: Array.<object>}} - The corpus, and a defect per unparsable source
 */
const validate = function(sources, suppressions = []) {
  logger.debug(`Xml validation started`)
  const corpus = []
  const defects = []
  const suppressed = suppressions.some((sup) => CHECK.includes(sup))
  for (const {file, content, subsets, absent} of sources) {
    try {
      corpus.push({
        file: file, content: content,
        ...compiled(xml.parsedFromString(content, subsets)),
        absent: absent,
      })
    } catch (err) {
      if (!suppressed) {
        let message = META.message
        if (err.namespace) {
          message = META.namespace
        }
        defects.push({
          name: CHECK,
          severity: META.severity,
          message: message,
          file: file,
          line: err.line,
          pos: err.pos,
        })
      }
    }
  }
  logger.debug(`Found ${defects.length} malformed stylesheets`)
  return {corpus: corpus, defects: defects}
}

module.exports = {
  validate,
  names,
}
