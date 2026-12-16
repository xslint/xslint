/*
 * SPDX-FileCopyrightText: Copyright (c) 2025-2026 Max Trunnikov
 * SPDX-License-Identifier: MIT
 */

const {configFrom} = require('../src/config')
const {kinds} = require('../src/resources/checks.json')
const assert = require('assert')
const fs = require('fs')
const path = require('path')
const os = require('os')

/**
 * Cases where a `.xslint.yml` of the given content, read from its own
 * directory, resolves one config field to an expected value.
 * @type {Array.<{name: string, content: string, field: string, expected: *}>}
 */
const CASES = [
  {
    name: 'reads the log level from the config file',
    content: 'log-level: debug\n',
    field: 'logLevel',
    expected: 'debug',
  },
  {
    name: 'parses the exclude globs into a list',
    content: 'exclude:\n  - "a/**"\n  - "b/**"\n',
    field: 'exclude',
    expected: ['a/**', 'b/**'],
  },
  {
    name: 'drops a rule graded to an unknown severity',
    content: 'rules:\n  short-names: bogus\n',
    field: 'rules',
    expected: {},
  },
  {
    name: 'ignores a non-numeric max-warnings',
    content: 'max-warnings: abc\n',
    field: 'maxWarnings',
    expected: null,
  },
  {
    name: 'ignores a non-boolean quiet',
    content: 'quiet: 3\n',
    field: 'quiet',
    expected: null,
  },
  {
    name: 'reads the entry points as a list of globs',
    content: 'entry:\n  - src/main.xsl\n  - "bin/*.xsl"\n',
    field: 'entry',
    expected: ['src/main.xsl', 'bin/*.xsl'],
  },
  {
    name: 'parses the chosen checks into a list',
    content: 'only:\n  - short\n  - unused-variable\n',
    field: 'only',
    expected: ['short', 'unused-variable'],
  },
  {
    name: 'reads the preset a run starts from',
    content: 'preset: all\n',
    field: 'preset',
    expected: 'all',
  },
  {
    name: 'reads the baseline a run compares against',
    content: 'baseline: build/xslint-baseline.json\n',
    field: 'baseline',
    expected: 'build/xslint-baseline.json',
  },
  {
    name: 'ignores a baseline that is not a string',
    content: 'baseline: 42\n',
    field: 'baseline',
    expected: null,
  },
  {
    name: 'ignores a preset that is not a string',
    content: 'preset:\n  - all\n',
    field: 'preset',
    expected: null,
  },
  {
    name: 'ignores an only that is not a list',
    content: 'only: short-names\n',
    field: 'only',
    expected: [],
  },
  {
    name: 'reads nothing off the retired stable tier',
    content: 'stable: true\n',
    field: 'stable',
    expected: undefined,
  },
  {
    name: 'ignores a log-level that is not a string',
    content: 'log-level: 5\n',
    field: 'logLevel',
    expected: null,
  },
  {
    name: 'ignores an exclude that is not a list',
    content: 'exclude: nope\n',
    field: 'exclude',
    expected: [],
  },
  {
    name: 'reads the globs of the names declared public',
    content: 'public:\n  - "logo*"\n',
    field: 'exposed',
    expected: ['logo*'],
  },
  {
    name: 'ignores a public that is not a list',
    content: 'public: nope\n',
    field: 'exposed',
    expected: [],
  },
  {
    name: 'answers an unknown key as a problem',
    content: 'bogus: 1\n',
    field: 'problems',
    expected: [`Unknown key 'bogus' in .xslint.yml`],
  },
  {
    name: 'answers a rule graded to an unknown severity as a problem',
    content: 'rules:\n  short-names: loud\n',
    field: 'problems',
    expected: [
      [
        `Invalid severity 'loud' for rule 'short-names' in .xslint.yml,`,
        'use one of off, warning, error',
      ].join(' '),
    ],
  },
  {
    name: 'answers a mistyped value as a problem',
    content: 'quiet: 3\n',
    field: 'problems',
    expected: [`Value of 'quiet' in .xslint.yml must be a boolean, ignoring it`],
  },
  {
    name: 'answers rules given as a scalar as one problem',
    content: 'rules: off\n',
    field: 'problems',
    expected: [
      `Value of 'rules' in .xslint.yml must be a mapping of rule names, ignoring it`,
    ],
  },
  {
    name: 'answers rules given as a list as one problem',
    content: 'rules: [unused-variable]\n',
    field: 'problems',
    expected: [
      `Value of 'rules' in .xslint.yml must be a mapping of rule names, ignoring it`,
    ],
  },
  {
    name: 'answers rules given as a number as a problem',
    content: 'rules: 5\n',
    field: 'problems',
    expected: [
      `Value of 'rules' in .xslint.yml must be a mapping of rule names, ignoring it`,
    ],
  },
  {
    name: 'reads the severity a rule gives beside its options',
    content: 'rules:\n  unabbreviated-axis: [error, {prefer: {parent: verbose}}]\n',
    field: 'rules',
    expected: {'unabbreviated-axis': 'error'},
  },
  {
    name: 'reads the options a rule gives beside its severity',
    content: 'rules:\n  unabbreviated-axis: [error, {prefer: {child: verbose}}]\n',
    field: 'options',
    expected: {'unabbreviated-axis': {prefer: {child: 'verbose'}}},
  },
  {
    name: 'reads a severity given alone in a list',
    content: 'rules:\n  short-names: [warning]\n',
    field: 'rules',
    expected: {'short-names': 'warning'},
  },
  {
    name: 'drops options graded to an unknown severity with their rule',
    content: 'rules:\n  short-names: [loud, {prefer: {self: verbose}}]\n',
    field: 'options',
    expected: {},
  },
  {
    name: 'answers options that are no mapping as a problem',
    content: 'rules:\n  short-names: [warning, verbose]\n',
    field: 'problems',
    expected: [
      [
        `Options of rule 'short-names' in .xslint.yml must be a single mapping,`,
        'ignoring them',
      ].join(' '),
    ],
  },
  {
    name: 'answers options left empty as a problem',
    content: 'rules:\n  unabbreviated-axis: [warning, ~]\n',
    field: 'problems',
    expected: [
      [
        `Options of rule 'unabbreviated-axis' in .xslint.yml must be a single`,
        'mapping, ignoring them',
      ].join(' '),
    ],
  },
  {
    name: 'answers options given as a list as a problem',
    content: 'rules:\n  unabbreviated-axis: [error, [parent, child]]\n',
    field: 'problems',
    expected: [
      [
        `Options of rule 'unabbreviated-axis' in .xslint.yml must be a single`,
        'mapping, ignoring them',
      ].join(' '),
    ],
  },
  {
    name: 'answers a rule listing more than a severity and options as a problem',
    content: 'rules:\n  short-names: [warning, {}, {}]\n',
    field: 'problems',
    expected: [
      [
        `Options of rule 'short-names' in .xslint.yml must be a single mapping,`,
        'ignoring them',
      ].join(' '),
    ],
  },
]

/**
 * The prose of every manual page, its fenced code left out, where an option
 * a check takes may be shown in an example and never explained (#898, #1172).
 * @return {string} - The prose of the pages, joined
 */
const manual = function() {
  const pages = path.resolve(__dirname, '..', 'src', 'resources', 'manual')
  return fs.readdirSync(pages)
    .map((page) => fs.readFileSync(path.join(pages, page), 'utf-8'))
    .flatMap((text) => text.split(/^```/m).filter((part, index) => index % 2 === 0))
    .join('\n')
}

describe('config', function() {
  it('leaves what an option of a check does to the check\'s own page', function() {
    assert.deepStrictEqual(
      Object.values(kinds).flatMap((kind) => Object.values(kind))
        .flatMap((check) => Object.keys(check.options ?? {}))
        .filter((option) => manual().includes(`\`${option}\``)),
      [],
      [
        'the manual says what an option of a check does, which the check\'s',
        'own page says, so every check given an option grows the manual by',
        'a clause and the two spellings drift apart (#898, #1172)',
      ].join(' '),
    )
  })
  it('returns empty defaults when there is no file', function() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xslint-cfg-'))
    const config = configFrom(undefined, dir)
    fs.rmSync(dir, {recursive: true, force: true})
    assert.deepStrictEqual(config, {
      rules: {},
      options: {},
      exclude: [],
      only: [],
      preset: null,
      maxWarnings: null,
      logLevel: null,
      quiet: null,
      entry: [],
      baseline: null,
      exposed: [],
      problems: [],
      base: dir,
      file: undefined,
    })
  })
  it('reads the rules from a file named explicitly', function() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xslint-cfg-'))
    const file = path.join(dir, 'custom.yml')
    fs.writeFileSync(file, 'rules:\n  short-names: off\n')
    const config = configFrom(file)
    fs.rmSync(dir, {recursive: true, force: true})
    assert.equal(config.rules['short-names'], 'off')
  })
  it('finds the nearest config walking up from a directory', function() {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'xslint-cfg-'))
    fs.writeFileSync(path.join(root, '.xslint.yml'), 'max-warnings: 5\n')
    const nested = path.join(root, 'a', 'b')
    fs.mkdirSync(nested, {recursive: true})
    const config = configFrom(undefined, nested)
    fs.rmSync(root, {recursive: true, force: true})
    assert.equal(config.maxWarnings, 5)
  })
  it('names the file it found walking up from a directory', function() {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'xslint-cfg-'))
    fs.writeFileSync(path.join(root, '.xslint.yml'), 'max-warnings: 7\n')
    const nested = path.join(root, 'c', 'd')
    fs.mkdirSync(nested, {recursive: true})
    assert.equal(
      configFrom(undefined, nested).file, path.join(root, '.xslint.yml'),
      'did not name the configuration file it read, which a caller publishing its problems needs',
    )
  })
  it('resolves the base to the directory of the config file', function() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xslint-cfg-'))
    const file = path.join(dir, '.xslint.yml')
    fs.writeFileSync(file, 'exclude:\n  - "x"\n')
    const config = configFrom(file)
    fs.rmSync(dir, {recursive: true, force: true})
    assert.equal(config.base, dir)
  })
  CASES.forEach(({name, content, field, expected}) => {
    it(name, function() {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xslint-cfg-'))
      fs.writeFileSync(path.join(dir, '.xslint.yml'), content)
      const config = configFrom(undefined, dir)
      fs.rmSync(dir, {recursive: true, force: true})
      assert.deepStrictEqual(config[field], expected)
    })
  })
})
