/*
 * SPDX-FileCopyrightText: Copyright (c) 2025-2026 Max Trunnikov
 * SPDX-License-Identifier: MIT
 */

const {logger, levels} = require('../src/logger')
const assert = require('assert')

/**
 * Set the level, run a logging action, and capture what reaches the console,
 * restoring the default level afterwards so no state leaks to other files.
 * @param {string} level - Level to set first
 * @param {function(): void} act - Logging to run
 * @return {string} - The captured output
 */
const captured = function(level, act) {
  const original = console.error
  const lines = []
  console.error = (...args) => lines.push(args.join(' '))
  try {
    logger.setLevel(level)
    act()
  } finally {
    console.error = original
    logger.setLevel(levels.INFO)
  }
  return lines.join('\n')
}

/**
 * Cases where a method logged at a given level does or does not reach output.
 * @type {Array.<{name: string, level: string, method: string, message: string,
 *  shown: boolean}>}
 */
const CASES = [
  {
    name: 'emits a debug line when the level allows it',
    level: levels.DEBUG,
    method: 'debug',
    message: 'dbg',
    shown: true,
  },
  {
    name: 'drops an info line above its level',
    level: levels.ERROR,
    method: 'info',
    message: 'inf',
    shown: false,
  },
  {
    name: 'drops a warning above its level',
    level: levels.ERROR,
    method: 'warn',
    message: 'wrn',
    shown: false,
  },
  {
    name: 'always emits an error line',
    level: levels.ERROR,
    method: 'error',
    message: 'err',
    shown: true,
  },
]

/**
 * Whether each kind of line a muted action logs at the debug level reaches
 * output. Only the debug trace gets through.
 * @type {Array.<{name: string, method: string, shown: boolean}>}
 */
const MUTED = [
  {name: 'should debug inside a muted action', method: 'debug', shown: true},
  {name: 'cannot inform inside a muted action', method: 'info', shown: false},
  {name: 'cannot warn inside a muted action', method: 'warn', shown: false},
]

describe('logger', function() {
  CASES.forEach(({name, level, method, message, shown}) => {
    it(name, function() {
      assert.equal(
        captured(level, () => logger[method](message)).includes(message),
        shown,
      )
    })
  })
  MUTED.forEach(({name, method, shown}) => {
    it(name, function() {
      assert.equal(
        captured(levels.DEBUG, () => logger.muted(() => logger[method]('hush')))
          .includes('hush'),
        shown,
      )
    })
  })
  it('should warn again once a muted action ends', function() {
    assert.ok(
      captured(levels.INFO, () => {
        logger.muted(() => logger.info('hush'))
        logger.warn('loud')
      }).includes('loud'),
    )
  })
  it('should hand back what a muted action returns', function() {
    assert.equal(logger.muted(() => 'quiet'), 'quiet')
  })
  it('should say a warning once inside a distinct action', function() {
    assert.equal(
      captured(levels.INFO, () => logger.distinct(() => {
        logger.warn('twice')
        logger.warn('twice')
      })).split('\n').filter((line) => line.includes('twice')).length,
      1,
      'says one warning twice inside a distinct action',
    )
  })
  it('should say a warning again once a distinct action ends', function() {
    assert.equal(
      captured(levels.INFO, () => {
        logger.distinct(() => logger.warn('again'))
        logger.distinct(() => logger.warn('again'))
      }).split('\n').filter((line) => line.includes('again')).length,
      2,
      'carries what one distinct action said into the next',
    )
  })
  it('should say a template again with other arguments', function() {
    assert.equal(
      captured(levels.INFO, () => logger.distinct(() => {
        logger.warn('File %s was not read', 'qx7.ent')
        logger.warn('File %s was not read', 'zr2.ent')
      })).split('\n').filter((line) => line.includes('was not read')).length,
      2,
      'drops a warning whose template another warning shared',
    )
  })
  it('should say a warning once across nested distinct actions', function() {
    assert.equal(
      captured(levels.INFO, () => logger.distinct(() => {
        logger.warn('nested')
        logger.distinct(() => logger.warn('nested'))
      })).split('\n').filter((line) => line.includes('nested')).length,
      1,
      'says again inside a nested action what the outer one said',
    )
  })
  it('should hand back what a distinct action returns', function() {
    assert.equal(logger.distinct(() => 'once'), 'once', 'loses the result')
  })
  it('warns about an unknown level', function() {
    assert.ok(
      captured(levels.DEBUG, () => logger.setLevel('nonsense'))
        .includes('incorrect'),
    )
  })
})
