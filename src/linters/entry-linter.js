/*
 * SPDX-FileCopyrightText: Copyright (c) 2025-2026 Max Trunnikov
 * SPDX-License-Identifier: MIT
 */

/*
 * `unreachable-module`, asked only where a project names the stylesheets its
 * build runs: a module no entry point reaches through `xsl:import` or
 * `xsl:include` is dead rather than broken, and the name-resolution errors
 * inside it fold into the one report (#1157). Without entry points every
 * stylesheet is one, and nothing is reported.
 */

const path = require('path')
const {graphOf, reaching, linked} = require('../import-graph')
const {logger} = require('../logger')
const {metaOf, suppressed} = require('../checks')

/**
 * Name of the check this linter owns.
 * @type {string}
 */
const CHECK = 'unreachable-module'

/**
 * Names of the checks this linter owns.
 * @type {Array.<string>}
 */
const names = [CHECK]

/**
 * The checks whose defects inside an unreachable module the report of the
 * module replaces: the ones a name that resolves nowhere draws.
 * @type {Array.<string>}
 */
const FOLDED = ['undefined-variable', 'broken-href']

/**
 * Defect metadata of the check.
 * @type {{severity: string, message: string}}
 */
const META = metaOf(CHECK)

/**
 * The modules no entry point reaches along `xsl:import` and `xsl:include`,
 * none at all where no entry point stands in the corpus.
 * @param {Array.<{file: string, xsl: Document}>} corpus - Parsed stylesheets
 * @param {Set.<string>} entries - Normalized paths of the entry points
 * @return {Set.<string>} - Normalized paths of the modules left unreached
 */
const unreached = function(corpus, entries) {
  let left = new Set()
  if (entries.size > 0) {
    const seen = reaching(entries, linked(graphOf(corpus), 'from', 'to'))
    left = new Set(
      corpus
        .map(({file}) => path.normalize(file))
        .filter((file) => !seen.has(file)),
    )
  }
  return left
}

/**
 * Lint the corpus for modules no entry point reaches.
 * @param {Array.<{file: string, xsl: Document}>} corpus - Parsed stylesheets
 * @param {Array.<string>} suppressions - Array of suppressed checks
 * @param {Set.<string>} entries - Normalized paths of the entry points
 * @return {{name: string, severity: string, message: string, file: string,
 *  line: number, pos: number}[]} - Defects found
 */
const lintByEntry = function(corpus, suppressions, entries) {
  logger.debug(`Entry linting started`)
  let defects = []
  if (!suppressed(CHECK, suppressions)) {
    const left = unreached(corpus, entries)
    defects = corpus
      .filter(({file}) => left.has(path.normalize(file)))
      .map(({file, xsl}) => ({
        name: CHECK,
        severity: META.severity,
        message: META.message,
        file: file,
        line: xsl.documentElement.lineNumber,
        pos: xsl.documentElement.columnNumber,
      }))
  }
  logger.debug(`Found ${defects.length} modules no entry point reaches`)
  return defects
}

module.exports = {
  lintByEntry,
  unreached,
  names,
  FOLDED,
}
