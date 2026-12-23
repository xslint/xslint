/*
 * SPDX-FileCopyrightText: Copyright (c) 2025-2026 Max Trunnikov
 * SPDX-License-Identifier: MIT
 */

const {metaOf, suppressed} = require('../checks')
const {walked} = require('../tree')
const {
  ELEMENTS, KNOWN, LITERALS, SHARED, XSLT, rowsOf, since, versionOf,
} = require('../xsl-version')
const {logger} = require('../logger')

/**
 * Name of the check this linter owns.
 * @type {string}
 */
const CHECK = 'attribute-newer-than-xslt-version'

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
 * The kind of node this check is about, which a walk yields beside text.
 * @type {number}
 */
const ATTRIBUTE = 2

/**
 * The mark a shadow attribute opens with, `_select` standing in for `select`.
 * @type {RegExp}
 */
const SHADOW = /^_/

/**
 * The version that introduced shadow attributes (XSLT 3.0 §3.13.1), so no
 * shadow is older than it, whatever attribute it stands in for.
 * @type {string}
 */
const SHADOWED = '3.0'

/**
 * The attributes each version defines on an element, by version: those of its
 * row and those every XSLT element shares, or those a literal result element
 * may carry in the XSLT namespace.
 * @param {Element} element - An element of a stylesheet
 * @return {{[version: string]: object}} - What each version added to it
 */
const vocabularyOf = function(element) {
  let vocabulary = Object.fromEntries(
    KNOWN.map((version) => [version, LITERALS[version]]),
  )
  if (element.namespaceURI === XSLT) {
    vocabulary = Object.fromEntries(
      KNOWN.map((version) => [version, {
        ...SHARED[version], ...ELEMENTS[version][element.localName],
      }]),
    )
  }
  return vocabulary
}

/**
 * The version that introduced an attribute on its element, or empty where no
 * version defines it there. A shadow is as old as the attribute it stands in
 * for and never older than shadows themselves.
 * @param {Node} attribute - An attribute of an element
 * @return {string} - The version that introduced it, or empty
 */
const introduced = function(attribute) {
  const vocabulary = vocabularyOf(attribute.ownerElement)
  const plain = attribute.localName.replace(SHADOW, '')
  const floor = KNOWN.find(
    (version) => Object.hasOwn(vocabulary[version], plain),
  ) ?? ''
  let found = floor
  if (SHADOW.test(attribute.localName) && floor !== '') {
    found = KNOWN.find(
      (version) => since(version, floor) && since(version, SHADOWED),
    )
  }
  return found
}

/**
 * Whether an attribute is one an XSLT version may define on its element: an
 * unprefixed one of an XSLT element the version in force defines, or one in
 * the XSLT namespace on a literal result element under a version XSLT knows.
 * What another namespace holds is an extension or result content, and an
 * element the version lacks is another check's to report.
 * @param {Node} attribute - An attribute of an element
 * @param {string} version - The version in force at its element
 * @return {boolean} - True when the version decides on it
 */
const governed = function(attribute, version) {
  const element = attribute.ownerElement
  let space = XSLT
  let known = rowsOf(LITERALS, version).length > 0
  if (element.namespaceURI === XSLT) {
    space = ''
    known = rowsOf(ELEMENTS, version).some(
      (row) => Object.hasOwn(row, element.localName),
    )
  }
  return known && (attribute.namespaceURI ?? '') === space
}

/**
 * Lint the corpus for an attribute a later XSLT version introduced than the
 * one in force at its element, which a processor of that version refuses or,
 * worse, runs past: a `tunnel="yes"` an XSLT 1.0 processor ignores leaves the
 * parameter empty downstream. Where no version is declared, nothing is (#1071).
 * @param {Array.<{file: string, xsl: Document}>} corpus - Parsed stylesheets
 * @param {Array.<string>} suppressions - Array of suppressed checks
 * @return {{name: string, severity: string, message: string, file: string,
 *  line: number, pos: number}[]} - Defects found
 */
const lintByAttribute = function(corpus, suppressions = []) {
  logger.debug(`Attribute linting started`)
  /**
   * @todo #1071:60min Report an attribute no version defines on its element,
   *  such as `select` misspelled on `xsl:value-of`, which a processor
   *  refuses with XTSE0090 and the rows of `src/xsl-version.js` tell apart.
   */
  const defects = []
  if (!suppressed(CHECK, suppressions)) {
    for (const {file, xsl} of corpus) {
      for (const attribute of walked(xsl).filter(
        (node) => node.nodeType === ATTRIBUTE,
      )) {
        const version = versionOf(attribute.ownerElement)
        const floor = introduced(attribute)
        if (floor !== '' && governed(attribute, version) &&
          !since(version, floor)) {
          defects.push({
            name: CHECK,
            severity: META.severity,
            message: META.message,
            file: file,
            line: attribute.lineNumber,
            pos: attribute.columnNumber,
          })
        }
      }
    }
  }
  logger.debug(`Found ${defects.length} attributes newer than their version`)
  return defects
}

module.exports = {
  lintByAttribute,
  names,
}
