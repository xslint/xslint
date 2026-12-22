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
 * The attributes the static phase reads on an element of top-level data that
 * is no XSLT one, spelled in the XSLT namespace; Saxon reads no shadow there
 * (#1306).
 * @type {Array.<string>}
 */
const STATIC = ['use-when', 'version']

/**
 * Whether an attribute of top-level data stays: a namespace declaration, or
 * one the static phase reads.
 * @param {Node} attribute - An attribute of a non-XSLT element of data
 * @return {boolean} - True when a processor reads it
 */
const read = function(attribute) {
  return attribute.namespaceURI === XMLNS ||
    (attribute.namespaceURI === XSLT && STATIC.includes(attribute.localName))
}

/**
 * Whether a node of top-level data goes: text, which nothing instantiates,
 * and an XSLT element, which nothing compiles there and which, stripped of
 * what the static phase does not read, every structural check would judge.
 * @param {Node} node - A child of an element of top-level data
 * @return {boolean} - True when it goes
 */
const idle = function(node) {
  return [node.TEXT_NODE, node.CDATA_SECTION_NODE].includes(node.nodeType) ||
    (node.nodeType === node.ELEMENT_NODE && node.namespaceURI === XSLT)
}

/**
 * Hollow a top-level data element to its non-XSLT elements, each holding its
 * namespace declarations and the `xsl:use-when` and `xsl:version` the static
 * phase reads, and nothing else (#1316).
 * @param {Element} top - A top-level data element
 */
const hollowed = function(top) {
  const pending = [top]
  while (pending.length) {
    const element = pending.pop()
    for (const attribute of Array.from(element.attributes)) {
      if (!read(attribute)) {
        element.removeAttributeNode(attribute)
      }
    }
    for (const child of Array.from(element.childNodes)) {
      if (idle(child)) {
        element.removeChild(child)
      } else if (child.nodeType === child.ELEMENT_NODE) {
        pending.push(child)
      }
    }
  }
}

/**
 * The document as a processor compiles it: every element `excluded` answers
 * for goes with all it holds, so no check judges what is never there, and
 * top-level data is `hollowed`, handed on as written for the checks reading
 * the prefixes a document spells. The walk removes nothing until it ends.
 * @param {Document} xsl - The parsed stylesheet
 * @return {{xsl: Document, data: Array.<Element>}} - The same document,
 *  pruned, and a copy of each top-level data element as written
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
  const tops = Array.from(xsl.documentElement.childNodes)
    .filter((child) => child.nodeType === 1 && documentary(child))
  const data = tops.map((top) => top.cloneNode(true))
  tops.forEach(hollowed)
  return {xsl: xsl, data: data}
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
 *  data: Array.<Element>, absent: Set}>, defects: Array.<object>}} - Parsed
 *  corpus and defects for the unparsable sources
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
