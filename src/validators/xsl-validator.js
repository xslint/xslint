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
 * Whether an element carries what a static phase reads even on data: a
 * `use-when`, a `version`, or a shadow attribute (#1316).
 * @param {Element} element - Element to test
 * @return {boolean} - True when a processor reads one of its attributes
 */
const read = function(element) {
  return Array.from(element.attributes).some((attr) =>
    ['use-when', 'version'].includes(attr.localName) ||
    attr.localName.startsWith('_'))
}

/**
 * Whether neither an element nor anything under it is read as data.
 * @param {Element} element - Element to test
 * @return {boolean} - True when the whole subtree may go
 */
const idle = function(element) {
  return !read(element) && Array.from(element.childNodes).every(
    (child) => child.nodeType !== 1 || idle(child))
}

/**
 * XSLT elements inside top-level data that nothing compiles: every idle
 * subtree rooted in one, the data around it kept so its namespaces and its
 * place among the imports still count (#1316).
 * @param {Element} root - The root of the stylesheet
 * @return {Array.<Element>} - The maximal idle XSLT subtrees of the data
 */
const inert = function(root) {
  const found = []
  const pending = Array.from(root.childNodes).filter(
    (child) => child.nodeType === 1 && documentary(child))
  while (pending.length) {
    const element = pending.pop()
    if (element.namespaceURI === XSLT && idle(element)) {
      found.push(element)
    } else {
      Array.from(element.childNodes).forEach((child) => {
        if (child.nodeType === 1) {
          pending.push(child)
        }
      })
    }
  }
  return found
}

/**
 * The document as a processor compiles it: every element `excluded` answers
 * for is removed with all it holds, so no check judges what is never there,
 * and so is XSLT inside top-level data, but for what a static phase reads
 * (#1316). The root stays whatever it says; the walk keeps a list of its own
 * rather than recursing, and removes nothing until it ends.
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
  for (const element of doomed.concat(inert(xsl.documentElement))) {
    if (element.parentNode) {
      element.parentNode.removeChild(element)
    }
  }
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
