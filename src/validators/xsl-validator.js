/*
 * SPDX-FileCopyrightText: Copyright (c) 2025-2026 Max Trunnikov
 * SPDX-License-Identifier: MIT
 */

const {xml} = require('../helpers')
const {excluded} = require('../conditions')
const {documentary} = require('../literals')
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
 * The attributes the static phase reads on an element of top-level data,
 * spelled in the XSLT namespace on any element but an XSLT one.
 * @type {Array.<string>}
 */
const STATIC = ['use-when', 'version']

/**
 * Whether the static phase reads an attribute on top-level data: a `use-when`
 * or a `version`, on an XSLT element in its shadow too, and the braces of any
 * shadow there. Saxon reads no `xsl:_use-when` on another element (#1306).
 * @param {Node} attribute - An attribute of top-level data
 * @return {boolean} - True when a processor evaluates it before compiling
 */
const statical = function(attribute) {
  let read = attribute.namespaceURI === XSLT &&
    STATIC.includes(attribute.localName)
  if (attribute.ownerElement.namespaceURI === XSLT) {
    read = !attribute.namespaceURI &&
      (STATIC.includes(attribute.name.replace(/^_/u, '')) ||
        (attribute.name.startsWith('_') && attribute.value.includes('{')))
  }
  return read
}

/**
 * Strip an element of top-level data to what a processor reads of it: its
 * namespace declarations and what the static phase reads, with a foreign
 * attribute left the name that binds its prefix and no value.
 * @param {Element} element - An element of top-level data
 * @return {Element} - The same element, stripped
 */
const bared = function(element) {
  for (const attribute of Array.from(element.attributes)) {
    if (attribute.namespaceURI === null || attribute.namespaceURI === XSLT) {
      if (!statical(attribute)) {
        element.removeAttributeNode(attribute)
      }
    } else if (attribute.namespaceURI !== XMLNS) {
      attribute.value = ''
      attribute.nodeValue = ''
    }
  }
  return element
}

/**
 * Whether a node of top-level data goes: text, which nothing instantiates,
 * and an XSLT element holding nothing the static phase reads.
 * @param {Node} node - A child of an element of top-level data
 * @param {Set.<Element>} held - The elements holding what it reads
 * @return {boolean} - True when no processor reads the node
 */
const idle = function(node, held) {
  return [node.TEXT_NODE, node.CDATA_SECTION_NODE].includes(node.nodeType) ||
    (node.nodeType === node.ELEMENT_NODE && node.namespaceURI === XSLT &&
      !held.has(node))
}

/**
 * Hollow a top-level data element to what a processor reads of it (#1316).
 * Nothing compiles it, but the static phase reads its `use-when`, `version`
 * and shadow attributes, and a namespace check its names, so an element
 * holding one stays, bared, and the rest goes.
 * @param {Element} top - A top-level data element
 */
const hollowed = function(top) {
  const held = new Set([top])
  for (const element of Array.from(top.getElementsByTagName('*'))) {
    if (Array.from(element.attributes).some(statical)) {
      for (let node = element; !held.has(node); node = node.parentNode) {
        held.add(node)
      }
    }
  }
  const pending = [top]
  while (pending.length) {
    const element = bared(pending.pop())
    for (const child of Array.from(element.childNodes)) {
      if (idle(child, held)) {
        element.removeChild(child)
      } else if (child.nodeType === child.ELEMENT_NODE) {
        pending.push(child)
      }
    }
  }
}

/**
 * The document as a processor compiles it: every element `excluded` answers
 * for is removed with all it holds, so no check judges what is never there,
 * nor a parent as if it still held it, and top-level data is `hollowed`. The
 * root is kept whatever it says; the walk keeps a list of its own rather than
 * recursing, and removes nothing until it ends.
 * @param {Document} xsl - The parsed stylesheet
 * @return {Document} - The same document, pruned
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
  Array.from(xsl.documentElement.childNodes)
    .filter((child) => child.nodeType === 1 && documentary(child))
    .forEach(hollowed)
  return xsl
}

/**
 * Build the corpus from raw stylesheet sources, validating that each one is
 * well-formed XML. A source that does not parse is reported as a defect where
 * the parser met its fault, and left out of the corpus, so the validators and
 * linters that follow run only over the stylesheets that parse, each as a
 * processor compiles it.
 * @param {Array.<{file: string, content: string, subsets: Map,
 *  absent: Set}>} sources - Raw stylesheets, each with the external subsets
 *  its entities name and the hrefs no file stands behind
 * @param {Array.<string>} suppressions - Array of suppressed checks
 * @return {{corpus: Array.<{file: string, content: string, xsl: Document,
 *  absent: Set}>, defects: Array.<object>}} - Parsed corpus and defects for
 *  the unparsable sources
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
        xsl: compiled(xml.parsedFromString(content, subsets)),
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
