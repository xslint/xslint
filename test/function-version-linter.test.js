/*
 * SPDX-FileCopyrightText: Copyright (c) 2025-2026 Max Trunnikov
 * SPDX-License-Identifier: MIT
 */

const {lintByFunctionVersion} = require('../src/linters/function-version-linter')
const {validate} = require('../src/validators/xpath-validator')
const {harness} = require('./packs')

describe('function-version-linter', function() {
  harness({
    dir: 'function-version-packs',
    noun: 'calls of a function newer than the version in force',
    run: (corpus, off) => lintByFunctionVersion(
      validate(corpus).expressions, off,
    ),
  })
})
