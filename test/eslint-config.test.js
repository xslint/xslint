/*
 * SPDX-FileCopyrightText: Copyright (c) 2025-2026 Max Trunnikov
 * SPDX-License-Identifier: MIT
 */

const {allFilesFrom} = require('../src/helpers')
const {ESLint, Linter} = require('eslint')
const {minimatch} = require('minimatch')
const path = require('path')
const fs = require('fs')
const assert = require('assert')

/**
 * The repository itself, and the directory holding the modules a run reads.
 * @type {string}
 */
const ROOT = path.resolve(__dirname, '..')

/**
 * Directory holding those modules.
 * @type {string}
 */
const SOURCES = path.join(ROOT, 'src')

/**
 * The source files a process may be started in, which is the whole of what
 * the spawn ban exempts. A ratchet both ways: a source file the ban fails to
 * reach turns red, and so does an entry whose file starts nothing (#929).
 * @type {Array.<string>}
 */
const SPAWNING = ['src/gitignore.js']

/**
 * The configuration as it stands.
 * @return {Promise.<Array>} - Every block of eslint.config.mjs, in order
 */
const configured = async function() {
  return (await import('../eslint.config.mjs')).default
}

/**
 * A ban as the configuration spells it, read off the configuration rather
 * than written down a second time, so a selector respelled is still the one
 * a gate asks about.
 * @param {Array} config - eslint.config.mjs as it stands
 * @param {string} fragment - Text the ban's selector carries and no other's
 * @return {object} - The restricted-syntax entry, or nothing
 */
const restriction = function(config, fragment) {
  return config
    .flatMap((entry) => entry.rules?.['no-restricted-syntax'] ?? [])
    .filter((one) => String(one.selector).includes(fragment))
    .pop()
}

/**
 * The selectors no-restricted-syntax holds a file to, as ESLint works them
 * out from every entry naming it.
 * @param {ESLint} eslint - A linter configured at the repository root
 * @param {string} file - Absolute path of the file
 * @return {Promise.<Array.<string>>} - Each selector, in the order applied
 */
const held = async function(eslint, file) {
  return (await eslint.calculateConfigForFile(file))
    .rules['no-restricted-syntax']
    .slice(1)
    .map((one) => one.selector)
}

/**
 * How many restricted-syntax defects a text draws as a file of a given name.
 * @param {ESLint} eslint - A linter configured at the repository root
 * @param {string} text - The source to lint
 * @param {string} named - Path the text is linted as, from the repository root
 * @return {Promise.<number>} - The number of defects that rule reports
 */
const restricted = async function(eslint, text, named) {
  return (await eslint.lintText(text, {filePath: path.join(ROOT, named)}))[0]
    .messages
    .filter((one) => one.ruleId === 'no-restricted-syntax')
    .length
}

/**
 * Where eslint.config.mjs lets a ban it defines stand unreported: the
 * selector and the message of a ban, which spell what it looks for.
 * @type {string}
 */
const DEFINITION = 'Property[key.name=/^(selector|message)$/] *'

/**
 * A ban with the narrowing eslint.config.mjs gives one it defines taken off,
 * and with any other wrapping left on, so a ban narrowed some other way still
 * differs from the one a module beside the config is held to.
 * @param {object} ban - A restricted-syntax entry
 * @return {object} - The entry as a module beside the config is held to it
 */
const unwrapped = function(ban) {
  const tail = `):not(${DEFINITION})`
  let selector = ban.selector
  if (selector.startsWith(':matches(') && selector.endsWith(tail)) {
    selector = selector.slice(':matches('.length, -tail.length)
  }
  return {...ban, selector}
}

/**
 * The rules ESLint holds a file to, each ban unwrapped and the bans sorted by
 * selector, so two files held to the same rules compare equal.
 * @param {ESLint} eslint - A linter configured at the repository root
 * @param {string} named - Path of the file from the repository root
 * @return {Promise.<object>} - Each rule's severity and options, by name
 */
const resolved = async function(eslint, named) {
  const rules = (await eslint.calculateConfigForFile(path.join(ROOT, named)))
    .rules
  return {
    ...rules,
    'no-restricted-syntax': rules['no-restricted-syntax'].slice(0, 1).concat(
      rules['no-restricted-syntax']
        .slice(1)
        .map(unwrapped)
        .sort((one, two) => one.selector.localeCompare(two.selector)),
    ),
  }
}

/**
 * The patterns `grunt eslint` hands ESLint, read off the Gruntfile through a
 * stand-in for grunt that keeps the configuration it is given and runs
 * nothing.
 * @return {Array.<string>} - The eslint target as the Gruntfile spells it
 */
const targeted = function() {
  const given = []
  require('../Gruntfile.js')({
    initConfig: (config) => given.push(config),
    loadNpmTasks: () => undefined,
    registerTask: () => undefined,
  })
  return given[0].eslint.target
}

/**
 * Whether a selector reports a file, asked of the rule itself rather than of
 * the text, so an exemption answers to what the ban actually reads.
 * @param {string} named - Path of the file from the repository root
 * @param {object} ban - The restricted-syntax entry to judge it by
 * @return {boolean} - TRUE when the selector reports the file
 */
const restricts = function(named, ban) {
  return new Linter()
    .verify(
      fs.readFileSync(path.resolve(ROOT, named), 'utf-8'),
      {rules: {'no-restricted-syntax': ['error', ban]}},
    )
    .some((one) => one.ruleId === 'no-restricted-syntax')
}

describe('eslint-config', function() {
  it('bans starting a process anywhere in the sources', async function() {
    assert.ok(
      restriction(await configured(), 'child_process'),
      [
        'nothing in eslint.config.mjs bans starting a child process, so the',
        'next one to ask git about a path spends a fork per entry and says',
        'nothing at all where git is absent (#929)',
      ].join(' '),
    )
  })
  it('holds every source file to that ban but the one that starts one',
    async function() {
      const ban = restriction(await configured(), 'child_process')
      const eslint = new ESLint({cwd: ROOT})
      const exempt = SPAWNING.map((named) => path.resolve(ROOT, named))
      const loose = []
      for (const file of allFilesFrom(SOURCES)) {
        if (file.endsWith('.js') && !exempt.includes(file)) {
          const rules = (await eslint.calculateConfigForFile(file)).rules
          if (
            !(rules['no-restricted-syntax'] ?? [])
              .some((one) => one.selector === ban.selector)
          ) {
            loose.push(path.relative(ROOT, file))
          }
        }
      }
      assert.deepEqual(
        loose,
        [],
        [
          'a source file falls outside the spawn ban, so the next git call',
          'written there is reported by nothing — which is what a whole',
          'block ignoring one file does to every selector that block',
          'carries (#929)',
        ].join(' '),
      )
    })
  it('exempts from it no file that starts no process', async function() {
    const ban = restriction(await configured(), 'child_process')
    assert.deepEqual(
      SPAWNING.filter((named) => !restricts(named, ban)),
      [],
      [
        'a file exempted from the spawn ban starts no process, so the',
        'exemption in eslint.config.mjs stands over nothing and the next',
        'file to take that name inherits it (#929)',
      ].join(' '),
    )
  })
  it('reports a module importing one source twice', async function() {
    assert.ok(
      (await new ESLint({cwd: ROOT}).lintText(
        `import {basename} from 'path'\nimport {dirname} from 'path'\nexport const one = [basename, dirname]\n`,
        {filePath: path.join(SOURCES, 'repeated.mjs')},
      ))[0].messages.some((one) => one.ruleId === 'no-duplicate-imports'),
      [
        'a source imported twice goes unreported, so the copy buys the note',
        'a module opens with a docblock the ten-line cap never charges (#1147)',
      ].join(' '),
    )
  })
  it('lints eslint.config.mjs as it lints the modules beside it',
    async function() {
      const named = 'eslint.config.mjs'
      assert.ok(
        targeted().some((pattern) => minimatch(named, pattern)) &&
          !(await new ESLint({cwd: ROOT}).isPathIgnored(named)),
        [
          'eslint.config.mjs stands outside what grunt eslint judges, so the',
          'one file every ban is written in is held to none of them (#789)',
        ].join(' '),
      )
    })
  it('holds eslint.config.mjs to every rule a module beside it is held to',
    async function() {
      const eslint = new ESLint({cwd: ROOT})
      assert.deepEqual(
        await resolved(eslint, 'eslint.config.mjs'),
        await resolved(eslint, 'beside.mjs'),
        [
          'eslint.config.mjs is spared a rule a module beside it is held to,',
          'so the file every ban is written in need not keep that rule (#789)',
        ].join(' '),
      )
    })
  it('reports in eslint.config.mjs what a ban it defines looks for elsewhere',
    async function() {
      const eslint = new ESLint({cwd: ROOT})
      const text = (await eslint.calculateConfigForFile(
        path.join(ROOT, 'beside.mjs'),
      ))
        .rules['no-restricted-syntax']
        .slice(1)
        .map((ban, index) =>
          `export const cited${index} = ${JSON.stringify(ban.message)}`)
        .join('\n')
      assert.equal(
        await restricted(eslint, text, 'eslint.config.mjs'),
        await restricted(eslint, text, 'beside.mjs'),
        [
          'eslint.config.mjs is spared a ban past the selector and the message',
          'defining one, so what the ban looks for goes unreported in the file',
          'that bans it (#789)',
        ].join(' '),
      )
    })
  it('narrows in eslint.config.mjs only a ban its own definition would draw',
    async function() {
      const named = 'eslint.config.mjs'
      assert.deepEqual(
        (await new ESLint({cwd: ROOT}).calculateConfigForFile(
          path.join(ROOT, named),
        ))
          .rules['no-restricted-syntax']
          .slice(1)
          .filter((ban) => unwrapped(ban).selector !== ban.selector)
          .filter((ban) => !restricts(named, unwrapped(ban)))
          .map((ban) => ban.message),
        [],
        [
          'eslint.config.mjs narrows a ban its own text never draws, so the',
          'exemption stands over nothing and spares the file a ban it never',
          'needed sparing (#789)',
        ].join(' '),
      )
    })
  it('holds eslint-local-rules.js to every rule Gruntfile.js is held to',
    async function() {
      const eslint = new ESLint({cwd: ROOT})
      assert.deepEqual(
        (await eslint.calculateConfigForFile(
          path.join(ROOT, 'eslint-local-rules.js'),
        )).rules,
        (await eslint.calculateConfigForFile(
          path.join(ROOT, 'Gruntfile.js'),
        )).rules,
        [
          'eslint-local-rules.js is spared a rule Gruntfile.js is held to, so',
          'the file implementing this project\'s rules need not keep them',
          '(#789)',
        ].join(' '),
      )
    })
  it('spares src/xslint.js no ban but the one on wiring a stage',
    async function() {
      const eslint = new ESLint({cwd: ROOT})
      const wired = await held(eslint, path.join(SOURCES, 'xslint.js'))
      const selectors = (await Promise.all(
        allFilesFrom(SOURCES)
          .filter((file) => file.endsWith('.js'))
          .map((file) => held(eslint, file)),
      )).flat()
      assert.deepEqual(
        [...new Set(selectors)].filter((one) => !wired.includes(one)),
        [restriction(await configured(), '-(linter|validator)').selector],
        [
          'src/xslint.js is spared a ban beside the one on wiring a stage, so',
          'what that ban looks for goes unreported in the module every stage',
          'meets (#789)',
        ].join(' '),
      )
    })
})
