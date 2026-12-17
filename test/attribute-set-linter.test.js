/*
 * SPDX-FileCopyrightText: Copyright (c) 2025-2026 Max Trunnikov
 * SPDX-License-Identifier: MIT
 */

const {lintByAttributeSet} = require('../src/linters/attribute-set-linter')
const {harness} = require('./packs')

describe('attribute-set-linter', function() {
  harness({
    dir: 'attribute-set-packs',
    noun: 'attribute set defects',
    run: (corpus, off) => lintByAttributeSet(corpus, off),
  })
})
