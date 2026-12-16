/*
 * SPDX-FileCopyrightText: Copyright (c) 2025-2026 Max Trunnikov
 * SPDX-License-Identifier: MIT
 */

const crypto = require('crypto')
const path = require('path')
const url = require('url')
const {delimited} = require('./fixes')
const {out} = require('./output')
const version = require('./version')
const {kinds} = require('./resources/checks.json')

/**
 * Defect severity mapped to a SARIF level, which a GitHub workflow command and
 * a Checkstyle severity spell alike.
 * @type {{warning: string, error: string}}
 */
const LEVEL = {warning: 'warning', error: 'error'}

/**
 * Defect severity mapped to a GitLab Code Quality severity, as ESLint's GitLab
 * formatter grades its warnings and errors.
 * @type {{warning: string, error: string}}
 */
const GRADE = {warning: 'minor', error: 'major'}

/**
 * Every check by its name, what a SARIF rule is described and graded by, so a
 * defect speaking for one sheet, as a stale baseline entry does, never renames
 * the rule its check stands for (#1214). A check worded two ways carries a
 * `summary` covering both, which describes its rule in place of `message`.
 * @type {{[name: string]: {severity: string, message: string}}}
 */
const CATALOG = Object.assign({}, ...Object.values(kinds))

/**
 * A defect's file as a path relative to the working directory, in posix form,
 * the shape the machine formats and GitHub code scanning expect. A file outside
 * the working directory, whose relative path would climb out with '..' (or is
 * absolute across drives), is named by its absolute path instead, so an
 * out-of-tree file is unambiguous rather than a confusing relative climb.
 * @param {string} file - Absolute path of the stylesheet
 * @return {string} - Relative posix path, or absolute when it would escape
 */
const located = function(file) {
  const relative = path.relative(process.cwd(), file)
  const escapes = relative === '..' ||
    relative.startsWith(`..${path.sep}`) ||
    path.isAbsolute(relative)
  let named = relative
  if (escapes) {
    named = file
  }
  return named.split(path.sep).join('/')
}

/**
 * Name a stylesheet by a URI reference, which SARIF requires, where a relative
 * path gets each segment percent-encoded and an absolute one a file URI.
 * @param {string} file - Absolute path of the stylesheet
 * @return {string} - URI reference of the stylesheet
 */
const addressed = function(file) {
  const named = located(file)
  let uri = named.split('/').map(encodeURIComponent).join('/')
  if (path.isAbsolute(file) && named === file.split(path.sep).join('/')) {
    uri = url.pathToFileURL(file).href
  }
  return uri
}

/**
 * Print defects as the human-readable lines that xslint has always emitted.
 * @param {Array.<object>} defects - Defects to print
 */
const text = function(defects) {
  for (const defect of defects) {
    out[defect.severity](
      '%s(%d:%d) %s (%s)',
      defect.file,
      defect.line,
      defect.pos,
      defect.message,
      defect.name,
    )
  }
}

/**
 * A defect as the JSON report carries it, with the fix under a key of its own
 * where it holds one — the span, the text it replaces and the tier, everything
 * a caller applying it needs and everything a record of what a corpus draws
 * needs, a replacement that changes being a behaviour change as much as a
 * detection that appears (#638).
 * @param {object} defect - The defect to render
 * @return {object} - What the report holds for it
 */
const rendered = function(defect) {
  const found = {
    rule: defect.name,
    severity: defect.severity,
    message: defect.message,
    file: located(defect.file),
    line: defect.line,
    column: defect.pos,
  }
  if (defect.fix) {
    found.fix = {
      line: defect.fix.line,
      column: defect.fix.col,
      value: defect.fix.value,
      replacement: defect.fix.replacement,
      suggestion: Boolean(defect.fix.suggestion),
    }
  }
  return found
}

/**
 * Print defects as a flat JSON array, one object per defect.
 * @param {Array.<object>} defects - Defects to print
 */
const json = function(defects) {
  console.log(JSON.stringify(defects.map(rendered), null, 2))
}

/**
 * Print defects as a SARIF 2.1.0 log. The rules are the checks the defects
 * present name, each graded as the run grades it, so the log is
 * self-contained; GitHub code scanning ingests it.
 * @param {Array.<object>} defects - Defects to print
 * @param {{[check: string]: string}} overrides - Severities the run gives
 *  checks over what they declare
 */
const sarif = function(defects, overrides = {}) {
  const rules = []
  const indexed = {}
  for (const defect of defects) {
    if (!Object.hasOwn(indexed, defect.name)) {
      indexed[defect.name] = rules.length
      rules.push({
        id: defect.name,
        shortDescription: {
          text: CATALOG[defect.name].summary ?? CATALOG[defect.name].message,
        },
        defaultConfiguration: {
          level: LEVEL[overrides[defect.name] ?? CATALOG[defect.name].severity],
        },
      })
    }
  }
  console.log(JSON.stringify({
    version: '2.1.0',
    $schema: 'https://json.schemastore.org/sarif-2.1.0.json',
    runs: [{
      tool: {driver: {name: 'xslint', version: version.what, rules: rules}},
      results: defects.map((defect) => ({
        ruleId: defect.name,
        ruleIndex: indexed[defect.name],
        level: LEVEL[defect.severity],
        message: {text: defect.message},
        locations: [{
          physicalLocation: {
            artifactLocation: {uri: addressed(defect.file)},
            region: {startLine: defect.line, startColumn: defect.pos},
          },
        }],
      })),
    }],
  }, null, 2))
}

/**
 * A fingerprint for each defect: a SHA-256 of its check, its file, its message
 * and how many defects before it share all three. The line stays out, so an
 * edit above a defect leaves GitLab seeing the same one, and the count tells
 * apart two defects of one check that one line holds.
 * @param {Array.<object>} defects - Defects in the order they are reported
 * @return {Array.<string>} - Their fingerprints, in the same order
 */
const fingerprints = function(defects) {
  const seen = new Map()
  return defects.map((defect) => {
    const key = JSON.stringify(
      [defect.name, located(defect.file), defect.message],
    )
    const repeat = seen.get(key) ?? 0
    seen.set(key, repeat + 1)
    return crypto.createHash('sha256').update(`${key}${repeat}`).digest('hex')
  })
}

/**
 * Print defects as a GitLab Code Quality report, a JSON array GitLab renders
 * as annotations on the merge request diff.
 * @param {Array.<object>} defects - Defects to print
 */
const gitlab = function(defects) {
  const marks = fingerprints(defects)
  console.log(JSON.stringify(defects.map((defect, at) => ({
    description: defect.message,
    check_name: defect.name,
    fingerprint: marks[at],
    severity: GRADE[defect.severity],
    location: {path: located(defect.file), lines: {begin: defect.line}},
  })), null, 2))
}

/**
 * Every character XML 1.0 can carry neither written nor referenced, which is
 * what its `Char` production leaves out.
 * @type {RegExp}
 */
const UNSPELLABLE = /[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu

/**
 * The references an attribute value needs past what {@link delimited} writes:
 * tab, line feed and carriage return, which a parser folds to spaces there,
 * and the `>` that libxml2 writes as a reference too.
 * @type {{[character: string]: string}}
 */
const REFERENCED = {'>': '&gt;', '\t': '&#9;', '\n': '&#10;', '\r': '&#13;'}

/**
 * Escape a value for a double-quoted XML attribute so a parser reads it back
 * unchanged, a character XML cannot carry at all standing as U+FFFD.
 * @param {string} data - Raw text
 * @return {string} - Escaped text
 */
const escapedAttribute = function(data) {
  return delimited(String(data).replace(UNSPELLABLE, '\uFFFD'), '"')
    .replace(/[>\t\n\r]/g, (one) => REFERENCED[one])
}

/**
 * Print defects as a Checkstyle XML report, one `file` element per file
 * holding its defects as `error` elements, the shape Jenkins Warnings NG
 * reads and Maven's `checkstyle:check` scans when told to skip its own run.
 * @param {Array.<object>} defects - Defects to print
 */
const checkstyle = function(defects) {
  const files = new Map()
  for (const defect of defects) {
    const name = located(defect.file)
    if (!files.has(name)) {
      files.set(name, [])
    }
    files.get(name).push(defect)
  }
  console.log([
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<checkstyle version="4.3">',
    ...[...files].flatMap(([name, held]) => [
      `  <file name="${escapedAttribute(name)}">`,
      ...held.map((defect) => [
        `    <error line="${defect.line}" column="${defect.pos}"`,
        ` severity="${LEVEL[defect.severity]}"`,
        ` message="${escapedAttribute(defect.message)}"`,
        ` source="${escapedAttribute(`xslint.${defect.name}`)}"/>`,
      ].join('')),
      '  </file>',
    ]),
    '</checkstyle>',
  ].join('\n'))
}

/**
 * Escape a value for the message data of a workflow command.
 * @param {string} data - Raw text
 * @return {string} - Escaped text
 */
const escapedData = function(data) {
  return String(data)
    .replace(/%/g, '%25')
    .replace(/\r/g, '%0D')
    .replace(/\n/g, '%0A')
}

/**
 * Escape a value for a property of a workflow command, where the property
 * delimiters also need escaping.
 * @param {string} data - Raw text
 * @return {string} - Escaped text
 */
const escapedProperty = function(data) {
  return escapedData(data).replace(/:/g, '%3A').replace(/,/g, '%2C')
}

/**
 * Print defects as GitHub Actions workflow commands, so a run inside a GitHub
 * Action renders each as an inline annotation on the pull-request diff with no
 * separate upload step.
 * @param {Array.<object>} defects - Defects to print
 */
const github = function(defects) {
  for (const defect of defects) {
    console.log(
      [
        `::${LEVEL[defect.severity]} `,
        `file=${escapedProperty(located(defect.file))},`,
        `line=${defect.line},col=${defect.pos},`,
        `title=${escapedProperty(defect.name)}`,
        `::${escapedData(defect.message)}`,
      ].join(''),
    )
  }
}

/**
 * Reporters by format name, each a function that writes given defects under
 * the severities the run gives checks.
 * @type {{[format: string]: function(Array.<object>, object): void}}
 */
const REPORTERS = {
  text: text,
  json: json,
  sarif: sarif,
  github: github,
  gitlab: gitlab,
  checkstyle: checkstyle,
}

/**
 * The reporter for a format, so a caller writes defects without knowing how.
 * @param {string} format - Format name (text, json, sarif, github, gitlab,
 *  or checkstyle)
 * @return {function(Array.<object>, object): void} - Reporter that writes the
 *  defects
 */
const reporterOf = function(format) {
  return REPORTERS[format]
}

module.exports = {
  reporterOf,
}
