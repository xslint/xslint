/*
 * SPDX-FileCopyrightText: Copyright (c) 2025-2026 Max Trunnikov
 * SPDX-License-Identifier: MIT
 */

const {
  ELEMENTS, LITERALS, SHARED, accepts, admits, originOf, versionOf,
} = require('../src/xsl-version')
const {xml, yaml} = require('../src/helpers')
const {nodes} = require('../src/xpath')
const path = require('path')
const assert = require('assert')

/**
 * Stylesheets paired with the version in force, at the root or at the node an
 * `at` selector picks out.
 * @type {Array.<{name: string, input: string, at: string, version: string}>}
 */
const ROOTS = yaml.parsedFromFile(
  path.resolve(__dirname, 'resources', 'xsl-version', 'roots.yaml'),
)

/**
 * Attribute values beside the notation of an XSLT 1.0 row and whether that
 * notation accepts them.
 * @type {Array.<{name: string, notation: string, value: string,
 *  accepted: boolean}>}
 */
const VALUES = yaml.parsedFromFile(
  path.resolve(__dirname, 'resources', 'xsl-version', 'values.yaml'),
)

/**
 * Argument counts beside a function signature of an XPath 1.0 row and whether
 * that signature admits them.
 * @type {Array.<{name: string, signature: string, count: number,
 *  admitted: boolean}>}
 */
const SIGNATURES = yaml.parsedFromFile(
  path.resolve(__dirname, 'resources', 'xsl-version', 'signatures.yaml'),
)

/**
 * Elements beside the number of the version that introduced each, `NaN` for
 * one no version of XSLT defines.
 * @type {Array.<{name: string, input: string, at: string, origin: number}>}
 */
const ORIGINS = yaml.parsedFromFile(
  path.resolve(__dirname, 'resources', 'xsl-version', 'origins.yaml'),
)

describe('xsl-version', function() {
  ROOTS.forEach((root) => {
    it(root.name, function() {
      const xsl = xml.parsedFromString(root.input)
      let node = xsl
      if (root.at !== undefined) {
        node = nodes(xsl, root.at)[0]
      }
      assert.equal(versionOf(node), root.version)
    })
  })
  VALUES.forEach((row) => {
    it(row.name, function() {
      assert.equal(accepts(row.notation, row.value), row.accepted)
    })
  })
  SIGNATURES.forEach((row) => {
    it(row.name, function() {
      assert.equal(admits(row.signature, row.count), row.admitted)
    })
  })
  ORIGINS.forEach((row) => {
    it(row.name, function() {
      const xsl = xml.parsedFromString(row.input)
      assert.deepStrictEqual(originOf(nodes(xsl, row.at)[0]), row.origin)
    })
  })
  it('reads every value a row of any version writes', function() {
    assert.doesNotThrow(
      () => Object.values(ELEMENTS).flatMap((row) => Object.values(row))
        .concat(Object.values(LITERALS), Object.values(SHARED))
        .flatMap((row) => Object.values(row))
        .map((notation) => accepts(notation, '')),
    )
  })
})
