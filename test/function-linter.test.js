/*
 * SPDX-FileCopyrightText: Copyright (c) 2025-2026 Max Trunnikov
 * SPDX-License-Identifier: MIT
 */

const {lintByFunction} = require('../src/linters/function-linter')
const {harness} = require('./packs')

describe('function-linter', function() {
  harness({
    dir: 'function-packs',
    noun: 'function defects',
    run: (corpus, off) => lintByFunction(corpus, off),
  })
})
