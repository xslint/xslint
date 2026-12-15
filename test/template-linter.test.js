/*
 * SPDX-FileCopyrightText: Copyright (c) 2025-2026 Max Trunnikov
 * SPDX-License-Identifier: MIT
 */

const {lintByTemplate} = require('../src/linters/template-linter')
const {harness} = require('./packs')

describe('template-linter', function() {
  harness({
    dir: 'template-packs',
    noun: 'template defects',
    run: (corpus, off) => lintByTemplate(corpus, off),
  })
})
