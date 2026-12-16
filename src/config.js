/*
 * SPDX-FileCopyrightText: Copyright (c) 2025-2026 Max Trunnikov
 * SPDX-License-Identifier: MIT
 */

const fs = require('fs')
const path = require('path')
const {yaml} = require('./helpers')
const {logger} = require('./logger')

/**
 * Name of the project configuration file.
 * @type {string}
 */
const NAME = '.xslint.yml'

/**
 * Severities a rule may be re-graded to, plus 'off' to disable it.
 * @type {Array.<string>}
 */
const SEVERITIES = ['off', 'warning', 'error']

/**
 * Top-level keys the configuration understands. Anything else is a typo worth
 * reporting rather than silently ignoring.
 * @type {Array.<string>}
 */
const KEYS = [
  'rules', 'exclude', 'only', 'preset', 'max-warnings', 'log-level', 'quiet',
  'baseline', 'entry', 'public',
]

/**
 * Nearest configuration file, searching from given directory up to the root.
 * @param {string} from - Directory to start the search in
 * @return {string|null} - Path of the found file, or null when none exists
 */
const located = function(from) {
  let dir = from
  let found = null
  while (!found) {
    const candidate = path.join(dir, NAME)
    if (fs.existsSync(candidate)) {
      found = candidate
    } else if (path.dirname(dir) === dir) {
      break
    } else {
      dir = path.dirname(dir)
    }
  }
  return found
}

/**
 * Value of a known key when it holds the expected type, noting a problem and
 * falling back to the default otherwise, so a mistyped value is as visible as
 * a mistyped key rather than silently ignored.
 * @param {object|null} raw - Parsed YAML, or null when there is no file
 * @param {string} key - Key to read
 * @param {function(*): boolean} ok - Whether the value has the expected type
 * @param {string} expected - Human name of the expected type, for the problem
 * @param {*} fallback - Value to use when the key is absent or mistyped
 * @param {Array.<string>} problems - Where a mistyped value is noted
 * @return {*} - The value when it fits, the fallback otherwise
 */
const typed = function(raw, key, ok, expected, fallback, problems) {
  const present = Boolean(raw) && Object.hasOwn(raw, key)
  const fits = present && ok(raw[key])
  if (present && !fits) {
    problems.push(`Value of '${key}' in ${NAME} must be ${expected}, ignoring it`)
  }
  let value = fallback
  if (fits) {
    value = raw[key]
  }
  return value
}

/**
 * Whether a parsed YAML value is a mapping, which is what options are.
 * @param {*} value - The value
 * @return {boolean} - True for a mapping, false for a scalar or a list
 */
const mapping = function(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * Normalize the parsed YAML into the configuration the linter consumes,
 * answering any unknown top-level key, any rule graded to an unknown severity,
 * any options beside a severity that are not one mapping, and any known key
 * holding the wrong type as a problem rather than dropping them silently, for
 * the caller to print or show where it will (#1128, #1172).
 * @param {object|null} raw - Parsed YAML, or null when there is no file
 * @return {{rules: object, options: object, exclude: Array, only: Array,
 *  entry: Array, preset: ?string, maxWarnings: ?number, logLevel: ?string,
 *  quiet: ?boolean, baseline: ?string, exposed: Array, problems: Array}} -
 *  Configuration, with the `public` globs as `exposed`
 */
const normalized = function(raw) {
  const problems = Object.keys(raw || {})
    .filter((key) => !KEYS.includes(key))
    .map((key) => `Unknown key '${key}' in ${NAME}`)
  const rules = {}
  const options = {}
  const graded = typed(
    raw, 'rules', mapping, 'a mapping of rule names', {}, problems,
  )
  for (const [name, given] of Object.entries(graded)) {
    const [severity, ...rest] = [given].flat()
    if (!SEVERITIES.includes(severity)) {
      problems.push(
        [
          `Invalid severity '${severity}' for rule '${name}' in ${NAME},`,
          `use one of ${SEVERITIES.join(', ')}`,
        ].join(' '),
      )
    } else if (rest.length > 1 || (rest.length === 1 && !mapping(rest[0]))) {
      rules[name] = severity
      problems.push(
        [
          `Options of rule '${name}' in ${NAME} must be a single mapping,`,
          'ignoring them',
        ].join(' '),
      )
    } else {
      rules[name] = severity
      if (rest.length === 1) {
        options[name] = rest[0]
      }
    }
  }
  return {
    rules: rules,
    options: options,
    exclude: typed(
      raw, 'exclude',
      (val) => Array.isArray(val) && val.every((it) => typeof it === 'string'),
      'a list of strings', [], problems,
    ),
    only: typed(
      raw, 'only',
      (val) => Array.isArray(val) && val.every((it) => typeof it === 'string'),
      'a list of strings', [], problems,
    ),
    preset: typed(
      raw, 'preset', (val) => typeof val === 'string', 'a string', null,
      problems,
    ),
    maxWarnings: typed(
      raw, 'max-warnings',
      (val) => typeof val === 'number' && !Number.isNaN(val), 'a number', null,
      problems,
    ),
    logLevel: typed(
      raw, 'log-level', (val) => typeof val === 'string', 'a string', null,
      problems,
    ),
    quiet: typed(
      raw, 'quiet', (val) => typeof val === 'boolean', 'a boolean', null,
      problems,
    ),
    entry: typed(
      raw, 'entry',
      (val) => Array.isArray(val) && val.every((it) => typeof it === 'string'),
      'a list of strings', [], problems,
    ),
    baseline: typed(
      raw, 'baseline', (val) => typeof val === 'string', 'a string', null,
      problems,
    ),
    exposed: typed(
      raw, 'public',
      (val) => Array.isArray(val) && val.every((it) => typeof it === 'string'),
      'a list of strings', [], problems,
    ),
    problems: problems,
  }
}

/**
 * What of the options a configuration gives one check the check takes, each
 * part it does not take answered as a problem and dropped: a key it names no
 * option or pair by, a value outside those a pair may hold, a value where a
 * mapping stands (#1172).
 * @param {*} given - What the configuration gives at this depth
 * @param {(object|Array.<string>)} declared - What the check takes there: the
 *  keys it names, or the values one may hold
 * @param {string} check - Name of the check
 * @param {Array.<string>} problems - Where each problem is noted
 * @param {Array.<string>} path - The keys leading here, none at the top
 * @return {*} - What the check takes of it, undefined for nothing
 */
const optioned = function(given, declared, check, problems, path = []) {
  const option = `Option '${path.join('.')}' of rule '${check}' in configuration`
  let taken
  if (Array.isArray(declared) && declared.includes(given)) {
    taken = given
  } else if (Array.isArray(declared)) {
    problems.push(
      `${option} cannot be '${given}', use one of ${declared.join(', ')}`,
    )
  } else if (!mapping(given)) {
    problems.push(
      `${option} must be a mapping of ${Object.keys(declared).join(', ')}`,
    )
  } else {
    taken = {}
    for (const [key, value] of Object.entries(given)) {
      if (Object.hasOwn(declared, key)) {
        const held = optioned(
          value, declared[key], check, problems, path.concat([key]),
        )
        if (held !== undefined) {
          taken[key] = held
        }
      } else {
        problems.push(
          [
            `Option '${path.concat([key]).join('.')}' of rule '${check}' in`,
            'configuration does not exist, use one of',
            Object.keys(declared).join(', '),
          ].join(' '),
        )
      }
    }
  }
  return taken
}

/**
 * Resolve the configuration: the file named by '--config' when given, otherwise
 * the nearest '.xslint.yml' from the working directory upward, otherwise the
 * empty defaults. The 'file' is the one read, absent when there is none, and
 * the 'base' the directory the globs resolve against — where the file lives,
 * or the search origin when there is no file (#1136).
 * @param {string|undefined} explicit - Path from '--config', if any
 * @param {string} from - Directory the search starts in
 * @return {object} - What {@link normalized} answers, with the `base` the
 *  globs resolve against and the `file` read, absent where there is none
 */
const configFrom = function(explicit, from = process.cwd()) {
  let file
  if (explicit) {
    file = path.resolve(from, explicit)
  } else {
    file = located(from) ?? undefined
  }
  let raw = null
  let base = from
  if (file) {
    raw = yaml.parsedFromFile(file)
    base = path.dirname(file)
    logger.debug(`Configuration loaded from ${file}`)
  }
  return {...normalized(raw), base: base, file: file}
}

module.exports = {
  configFrom,
  optioned,
}
