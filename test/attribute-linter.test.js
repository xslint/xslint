/*
 * SPDX-FileCopyrightText: Copyright (c) 2025-2026 Max Trunnikov
 * SPDX-License-Identifier: MIT
 */

const {lintByAttribute} = require('../src/linters/attribute-linter')
const {harness} = require('./packs')

describe('attribute-linter', function() {
  harness({
    dir: 'attribute-packs',
    noun: 'attributes newer than the version in force',
    run: (corpus, off) => lintByAttribute(corpus, off),
  })
})
