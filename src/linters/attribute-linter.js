/*
 * SPDX-FileCopyrightText: Copyright (c) 2025-2026 Max Trunnikov
 * SPDX-License-Identifier: MIT
 */

const {metaOf, suppressed} = require('../checks')
const {walked} = require('../tree')
const {literal} = require('../literals')
const {
  ELEMENTS, KNOWN, LITERALS, SHARED, XSLT, rowsOf, since, versionOf,
} = require('../xsl-version')
const {logger} = require('../logger')

/**
 * Name of the check on an attribute newer than the version in force.
 * @type {string}
 */
const NEWER = 'attribute-newer-than-xslt-version'

/**
 * Name of the check on an attribute in the XSLT namespace that no version
 * defines on the literal result element carrying it.
 * @type {string}
 */
const UNKNOWN = 'unknown-xslt-attribute'

/**
 * Names of the checks this linter owns.
 * @type {Array.<string>}
 */
const names = [NEWER, UNKNOWN]

/**
 * Defect metadata of each check, by its name.
 * @type {{[check: string]: {severity: string, message: string}}}
 */
const META = {[NEWER]: metaOf(NEWER), [UNKNOWN]: metaOf(UNKNOWN)}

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
 * The version from which a processor refuses an attribute in the XSLT
 * namespace that a literal result element may not carry (XTSE0805), which
 * xsltproc runs past in an XSLT 1.0 stylesheet.
 * @type {string}
 */
const STRICT = '2.0'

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
 * for and never older than shadows themselves; only an XSLT element carries
 * one (XSLT 3.0 §3.13.2), so `xsl:_use-when` on any other is no shadow.
 * @param {Node} attribute - An attribute of an element
 * @return {string} - The version that introduced it, or empty
 */
const introduced = function(attribute) {
  const element = attribute.ownerElement
  const vocabulary = vocabularyOf(element)
  const shadow = element.namespaceURI === XSLT &&
    SHADOW.test(attribute.localName)
  let plain = attribute.localName
  if (shadow) {
    plain = plain.replace(SHADOW, '')
  }
  const floor = KNOWN.find(
    (version) => Object.hasOwn(vocabulary[version], plain),
  ) ?? ''
  let found = floor
  if (shadow && floor !== '') {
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
 * Whether an attribute belongs to a later XSLT version than the one in force
 * at its element.
 * @param {Node} attribute - An attribute of an element
 * @param {string} version - The version in force at its element
 * @return {boolean} - True when the version predates the attribute
 */
const newer = function(attribute, version) {
  const floor = introduced(attribute)
  return floor !== '' && governed(attribute, version) &&
    !since(version, floor)
}

/**
 * Whether an attribute is one in the XSLT namespace that no version defines
 * on the literal result element carrying it, under a version XSLT knows from
 * `STRICT` up: above the latest, a processor runs forwards-compatibly and
 * ignores it.
 * @param {Node} attribute - An attribute of an element
 * @param {string} version - The version in force at its element
 * @return {boolean} - True when a processor of that version refuses it
 */
const unknown = function(attribute, version) {
  return attribute.namespaceURI === XSLT && introduced(attribute) === '' &&
    KNOWN.includes(version) && since(version, STRICT) &&
    literal(attribute.ownerElement)
}

/**
 * How each check judges an attribute under the version in force.
 * @type {{[check: string]: function(Node, string): boolean}}
 */
const JUDGES = {[NEWER]: newer, [UNKNOWN]: unknown}

/**
 * Lint the corpus for an attribute the version in force at its element lacks:
 * a later version's, which a processor refuses or, worse, runs past, as XSLT
 * 1.0 does a `tunnel="yes"`, leaving the parameter empty (#1071), or one in
 * the XSLT namespace no version puts on a literal result element, which it
 * refuses (#1498). Where no version is declared, nothing is.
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
  const asked = names.filter((name) => !suppressed(name, suppressions))
  let defects = []
  if (asked.length > 0) {
    defects = corpus.flatMap(({file, xsl}) => walked(xsl)
      .filter((node) => node.nodeType === ATTRIBUTE)
      .flatMap((attribute) => {
        const version = versionOf(attribute.ownerElement)
        return asked.filter((check) => JUDGES[check](attribute, version))
          .map((check) => ({
            name: check,
            severity: META[check].severity,
            message: META[check].message,
            file: file,
            line: attribute.lineNumber,
            pos: attribute.columnNumber,
          }))
      }))
  }
  logger.debug(`Found ${defects.length} attributes no version in force defines`)
  return defects
}

module.exports = {
  lintByAttribute,
  names,
}
