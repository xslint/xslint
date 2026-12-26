/*
 * SPDX-FileCopyrightText: Copyright (c) 2025-2026 Max Trunnikov
 * SPDX-License-Identifier: MIT
 */

const {err} = require('./output')
const {format} = require('util')

/**
 * Log levels.
 * @type {{ERROR: string, INFO: string, DEBUG: string, WARNING: string}}
 */
const LOG_LEVELS = {
  DEBUG: 'debug',
  INFO: 'info',
  WARNING: 'warning',
  ERROR: 'error',
}

/**
 * Log levels as numbers.
 * @type {{[p: string]: number}}
 */
const LEVELS = {
  [LOG_LEVELS.DEBUG]: 0,
  [LOG_LEVELS.INFO]: 1,
  [LOG_LEVELS.WARNING]: 2,
  [LOG_LEVELS.ERROR]: 3,
}

let currentLevel = LEVELS[LOG_LEVELS.INFO]

/**
 * Whether a `muted` action is running, which holds back its notes and
 * warnings and lets its debug trace through.
 * @type {boolean}
 */
let hushed = false

/**
 * The warnings, formatted, that the outermost running `distinct` action has
 * said, a record a nested one shares; with none running the list is empty and
 * every warning is said.
 * @type {Array.<Set.<string>>}
 */
let said = []

/**
 * Logger.
 * @type {{debug: function(...*), info: function(...*), warn: function(...*),
 *  error: function(...*), setLevel: function(string),
 *  muted: function(function(): *): *, distinct: function(function(): *): *}}
 */
const logger = {
  debug: (msg, ...args) => {
    if (currentLevel <= LEVELS[LOG_LEVELS.DEBUG]) {
      err.debug(msg, ...args)
    }
  },
  info: (msg, ...args) => {
    if (!hushed && currentLevel <= LEVELS[LOG_LEVELS.INFO]) {
      err.info(msg, ...args)
    }
  },
  warn: (msg, ...args) => {
    if (
      !hushed && currentLevel <= LEVELS[LOG_LEVELS.WARNING] &&
      !said.some((warnings) => warnings.has(format(msg, ...args)))
    ) {
      said.forEach((warnings) => warnings.add(format(msg, ...args)))
      err.warning(msg, ...args)
    }
  },
  error: (msg, ...args) => err.error(msg, ...args),
  setLevel: (level) => {
    level = level.toLowerCase()
    if (!Object.hasOwn(LEVELS, level)) {
      logger.warn(
        [
          'The incorrect option --log-level provided: "%s".',
          'Possible options are %s. The default log level "info" is set',
        ].join(' '),
        level,
        Object.values(LOG_LEVELS).map((lvl) => `"${lvl}"`).join(', '),
      )
    } else {
      currentLevel = LEVELS[level]
      logger.debug(`Log level set to '${level}'`)
    }
  },
  muted: (act) => {
    const before = hushed
    hushed = true
    try {
      return act()
    } finally {
      hushed = before
    }
  },
  distinct: (act) => {
    const before = said
    said = [before[0] ?? new Set()]
    try {
      return act()
    } finally {
      said = before
    }
  },
}

/**
 * The log level a quiet flag and an explicit level resolve to: quiet forces
 * warnings-only, otherwise the explicit level, otherwise info.
 * @param {boolean|null|undefined} quiet - Whether to drop informational logs
 * @param {string|null|undefined} level - Explicit level, if any
 * @return {string} - The level to set
 */
const leveled = function(quiet, level) {
  let chosen = level ?? LOG_LEVELS.INFO
  if (quiet) {
    chosen = LOG_LEVELS.WARNING
  }
  return chosen
}

module.exports = {
  logger,
  leveled,
  levels: LOG_LEVELS,
}
