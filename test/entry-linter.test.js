/*
 * SPDX-FileCopyrightText: Copyright (c) 2025-2026 Max Trunnikov
 * SPDX-License-Identifier: MIT
 */

const {lintByEntry} = require('../src/linters/entry-linter')
const {harness} = require('./packs')
const path = require('path')

describe('entry-linter', function() {
  harness({
    dir: 'entry-packs',
    noun: 'unreachable modules',
    run: (corpus, off, options) => lintByEntry(
      corpus, off,
      new Set(
        (options['unreachable-module'].entry ?? []).map(path.normalize),
      ),
    ),
  })
})
