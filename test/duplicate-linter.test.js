/*
 * SPDX-FileCopyrightText: Copyright (c) 2025-2026 Max Trunnikov
 * SPDX-License-Identifier: MIT
 */

const {lintByDuplicate} = require('../src/linters/duplicate-linter')
const {harness} = require('./packs')

describe('duplicate-linter', function() {
  harness({
    dir: 'duplicate-packs',
    noun: 'duplicate declarations',
    run: (corpus, off) => lintByDuplicate(corpus, off),
  })
})
