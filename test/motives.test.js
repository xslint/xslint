/*
 * SPDX-FileCopyrightText: Copyright (c) 2025-2026 Max Trunnikov
 * SPDX-License-Identifier: MIT
 */

/*
 * The gate over what a motive shows. Every `xsl` example under `Incorrect:`
 * is linted with only its check on and must draw it, every one under
 * `Correct:` must not, and none may draw a validation check but its own, so
 * a motive can no longer drift from its check unseen (#552).
 */

const {allFilesFrom} = require('../src/helpers')
const {lint, suffixed} = require('../src/xslint')
const {validate} = require('../src/validators/xsl-validator')
const {XSLT} = require('../src/xsl-version')
const {kinds} = require('../src/resources/checks.json')
const path = require('path')
const fs = require('fs')
const assert = require('assert')

/**
 * Directory holding the check rationales.
 * @type {string}
 */
const MOTIVES = path.resolve(__dirname, '..', 'src', 'resources', 'motives')

/**
 * Directory holding the stylesheets a fragment is set into, and the motives
 * the gate is tried on.
 * @type {string}
 */
const RESOURCES = path.resolve(__dirname, 'resources', 'motives')

/**
 * The comment in a wrapping stylesheet that an example takes the place of.
 * @type {string}
 */
const MARKER = '<!-- example -->'

/**
 * The XSLT elements a stylesheet holds at its top level. A fragment made of
 * these alone is set among them; any other is set in the body of a template.
 * @type {Array.<string>}
 */
const DECLARATIONS = [
  'accumulator', 'attribute-set', 'character-map', 'decimal-format',
  'function', 'global-context-item', 'import', 'import-schema', 'include',
  'key', 'mode', 'namespace-alias', 'output', 'param', 'preserve-space',
  'strip-space', 'template', 'use-package', 'variable',
]

/**
 * A comment standing alone on its line and holding one word. It opens a
 * module of an example spanning several only where that word names a
 * stylesheet, as `<!-- a.xsl -->` does, so a `<!-- ... -->` stays content.
 * @type {RegExp}
 */
const COMMENTED = /^<!-- ([\w/.-]+) -->\n/gm

/**
 * A fenced `xsl` block and what it holds.
 * @type {RegExp}
 */
const FENCED = /^```xsl\n([^]*?)^```$/gm

/**
 * A line opening with the side the examples below it stand on.
 * @type {RegExp}
 */
const SIDED = /^(Incorrect|Correct)\b/gm

/**
 * What a motive never names: a fix tier, the flag that applies one, or a
 * ticket, all of which describe the tool rather than the construct.
 * @type {RegExp}
 */
const TIERED = /--fix|report-only|(?<!&)#\d+/gi

/**
 * The checks every example is held to besides its own: a stylesheet that is
 * not well-formed, or holds an expression the grammar refuses, never reaches
 * the check it was written to show.
 * @type {Array.<string>}
 */
const VALIDATIONS = Object.keys(kinds.validation)

/**
 * The motives whose incorrect examples cannot draw their check, each beside
 * why. Each is still held to the rest of the gate, and its entry goes red the
 * day every incorrect example of it draws the check.
 * @type {{[name: string]: string}}
 */
const TETHERED = {
  'unreachable-module': [
    'which modules are entry points is a fact of the configuration, which no',
    'example carries',
  ].join(' '),
  'broken-href': [
    'whether an href names a missing file is a fact of the disk, which no',
    'example carries',
  ].join(' '),
  'function-complexity': [
    'a comment stands for the fifty elements past which a function is',
    'reported, as the elements themselves would bury the lesson',
  ].join(' '),
  'oversized-template': [
    'a comment stands for the hundred elements past which a template is',
    'reported, as the elements themselves would bury the lesson',
  ].join(' '),
}

/**
 * Every motive of every kind, read.
 * @return {Array.<{kind: string, name: string, motive: string}>} - Them all
 */
const motives = function() {
  return Object.keys(kinds).flatMap((kind) => allFilesFrom(
    path.join(MOTIVES, kind),
  ).map((file) => ({
    kind,
    name: path.basename(file, '.md'),
    motive: fs.readFileSync(file, 'utf-8'),
  })))
}

/**
 * Every `xsl` example a motive shows, beside the side the last line above it
 * opening with `Incorrect` or `Correct` puts it on, so an `or:` keeps the side
 * it follows.
 * @param {string} motive - The markdown of a motive
 * @return {Array.<{side: string, text: string}>} - The examples, in order
 */
const examplesOf = function(motive) {
  return [...motive.matchAll(FENCED)].map((fence) => ({
    side: [...motive.slice(0, fence.index).matchAll(SIDED)].pop()?.[1],
    text: fence[1],
  }))
}

/**
 * A wrapping stylesheet with an example in place of its marker.
 * @param {string} wrapper - Which: `declarations` or `instructions`
 * @param {string} text - The example
 * @return {string} - The stylesheet holding it
 */
const spliced = function(wrapper, text) {
  return fs.readFileSync(path.join(RESOURCES, `${wrapper}.xsl`), 'utf-8')
    .split(MARKER).join(text)
}

/**
 * Whether every element at the top of a fragment is a declaration, asked of
 * it set among them. A fragment that is not well-formed parses nowhere, so
 * where it goes does not matter.
 * @param {string} text - The fragment
 * @return {boolean} - True when it belongs at the top level
 */
const declared = function(text) {
  return validate([{file: 'fragment', content: spliced('declarations', text)}])
    .corpus.flatMap((module) => [...module.xsl.documentElement.childNodes])
    .filter((node) => node.nodeType === node.ELEMENT_NODE)
    .every((node) => node.namespaceURI === XSLT &&
      DECLARATIONS.includes(node.localName))
}

/**
 * A module as a run reads it: whole where it binds the XSLT namespace
 * itself, and otherwise a fragment set into a 3.0 stylesheet, the version a
 * reader takes one to be in. A motive whose check needs another version
 * spells its own root.
 * @param {string} text - One module of an example
 * @return {string} - The stylesheet it stands for
 */
const wrapped = function(text) {
  let held = text
  if (!text.includes(XSLT)) {
    let wrapper = 'instructions'
    if (declared(text)) {
      wrapper = 'declarations'
    }
    held = spliced(wrapper, text)
  }
  return held
}

/**
 * The lines of an example that open a module, each naming its file.
 * @param {string} text - The example
 * @return {Array.<RegExpMatchArray>} - The headers, in order
 */
const headersOf = function(text) {
  return [...text.matchAll(COMMENTED)].filter((header) => suffixed(header[1]))
}

/**
 * Whether an example holds text above its first module header, which no
 * module would carry into the run.
 * @param {string} text - The example
 * @return {boolean} - True when something stands there
 */
const strayed = function(text) {
  return text.slice(0, headersOf(text)[0]?.index ?? 0).trim().length > 0
}

/**
 * The sources an example stands for: one per module a header opens, reaching
 * to the next, or the whole of it as one where it holds no header.
 * @param {string} text - The example
 * @param {string} name - The check it shows, naming a lone module
 * @return {Array.<{file: string, content: string}>} - The sources
 */
const modulesOf = function(text, name) {
  const headers = headersOf(text)
  let modules = [{file: `${name}.xsl`, content: wrapped(text)}]
  if (headers.length > 0) {
    modules = headers.map((header, index) => ({
      file: header[1],
      content: wrapped(text.slice(
        header.index + header[0].length, headers[index + 1]?.index,
      )),
    }))
  }
  return modules
}

/**
 * How a motive's examples depart from what the gate asks, in two lists: the
 * incorrect examples drawing nothing, which a tethered motive is allowed, and
 * every other departure, which none is.
 * @param {string} name - The check the motive is for
 * @param {string} motive - Its markdown
 * @return {{quiet: Array.<string>, faults: Array.<string>}} - The departures
 */
const departuresOf = function(name, motive) {
  const shown = examplesOf(motive).map((example, index) => ({
    side: example.side,
    place: index + 1,
    strayed: strayed(example.text),
    drawn: lint(modulesOf(example.text, name), {only: [name, ...VALIDATIONS]})
      .map((defect) => defect.name),
  }))
  const quiet = shown
    .filter((one) => one.side === 'Incorrect' && !one.drawn.includes(name))
    .map((one) => `incorrect example ${one.place} draws no ${name}`)
  const faults = ['Incorrect', 'Correct']
    .filter((side) => !shown.some((one) => one.side === side))
    .map((side) => `shows no ${side} example`)
    .concat(shown.filter((one) => one.side === undefined)
      .map((one) => `example ${one.place} stands under no Incorrect or Correct`))
    .concat(shown.filter((one) => one.strayed)
      .map((one) => `example ${one.place} holds text above its first module`))
    .concat(shown.filter((one) => one.side === 'Correct')
      .filter((one) => one.drawn.includes(name))
      .map((one) => `correct example ${one.place} draws ${name}`))
    .concat(shown.flatMap((one) => [...new Set(one.drawn)]
      .filter((drawn) => drawn !== name && VALIDATIONS.includes(drawn))
      .map((drawn) => `example ${one.place} draws ${drawn}`)))
  return {quiet, faults}
}

/**
 * How a table of tethers departs from the motives it names: an entry naming
 * no motive, one whose motive draws its check from every incorrect example
 * now, and any other departure of a tethered motive, which no tether excuses.
 * @param {{[name: string]: string}} tethers - Check names, each beside why
 * @param {Array.<{name: string, motive: string}>} read - The motives
 * @return {Array.<string>} - The departures
 */
const unmooredOf = function(tethers, read) {
  return Object.keys(tethers).flatMap((name) => {
    const held = read.filter((one) => one.name === name)
    let found = [`${name} names no motive`]
    if (held.length > 0) {
      const {quiet, faults} = departuresOf(name, held[0].motive)
      found = faults.map((one) => `${name}: ${one}`)
      if (quiet.length === 0) {
        found = found.concat(`${name} stands alone, so its entry goes`)
      }
    }
    return found
  })
}

/**
 * Every fix tier, fix flag and ticket a motive names in its prose, its fenced
 * blocks left out.
 * @param {string} motive - The markdown of a motive
 * @return {Array.<string>} - What it names, in order
 */
const tiersOf = function(motive) {
  return [...motive.replace(/```[^]*?```/g, ' ').matchAll(TIERED)]
    .map((match) => match[0])
}

describe('motives', function() {
  it('draws each check from every incorrect example of its motive and no correct one',
    function() {
      assert.deepStrictEqual(
        motives()
          .filter(({name}) => !Object.hasOwn(TETHERED, name))
          .flatMap(({kind, name, motive}) => {
            const {quiet, faults} = departuresOf(name, motive)
            return quiet.concat(faults).map((one) => `${kind}/${name}: ${one}`)
          }),
        [],
        [
          'a motive shows an example its check does not judge the way the',
          'motive says, or one no processor reads, so the motive teaches what',
          'the check does not hold. Fix the example; where an incorrect one',
          'cannot draw its check on its own, or the check is what is wrong,',
          'tether the motive in test/motives.test.js and name why',
        ].join(' '),
      )
    })
  it('tethers a motive only while an incorrect example of it cannot draw its check',
    function() {
      assert.deepStrictEqual(
        unmooredOf(TETHERED, motives()), [],
        [
          'an entry of TETHERED in test/motives.test.js no longer holds: its',
          'motive draws its check from every incorrect example now, or departs',
          'from the gate in a way no tether excuses, or is gone',
        ].join(' '),
      )
    })
  it('names no fix tier, fix flag or ticket in the prose of any motive',
    function() {
      assert.deepStrictEqual(
        motives()
          .filter(({motive}) => tiersOf(motive).length > 0)
          .map(({kind, name, motive}) => `${kind}/${name}: ${tiersOf(motive)}`),
        [],
        [
          'a motive names a fix tier, --fix or a ticket, which describe the',
          'tool and go stale with it, where a motive teaches the construct',
        ].join(' '),
      )
    })
  for (const [what, name, motive, departures] of [
    ['an incorrect example drawing nothing', 'blank-nested-if', 'quiet.md',
      ['incorrect example 1 draws no blank-nested-if']],
    ['a correct example drawing its check', 'blank-nested-if', 'loud.md',
      ['correct example 2 draws blank-nested-if']],
    ['an example no parser reads', 'blank-nested-if', 'broken.md',
      ['example 2 draws malformed-stylesheet']],
    ['a motive with no correct example', 'blank-nested-if', 'unpaired.md',
      ['shows no Correct example']],
    ['an example above every side', 'blank-nested-if', 'unsided.md',
      ['example 1 stands under no Incorrect or Correct']],
    ['a comment that names no stylesheet inside an example', 'blank-nested-if',
      'commented.md', ['correct example 2 draws blank-nested-if']],
    ['text above the first module of an example', 'blank-nested-if',
      'stray.md', ['example 2 holds text above its first module']],
    ['nothing in fragments each set where what it holds belongs',
      'function-template-is-not-child-of-stylesheet', 'placed.md', []],
    ['nothing in a literal element named like a declaration',
      'stylesheet-has-no-templates', 'literal.md', []],
  ]) {
    it(`finds ${what}`, function() {
      const {quiet, faults} = departuresOf(
        name, fs.readFileSync(path.join(RESOURCES, motive), 'utf-8'),
      )
      assert.deepStrictEqual(
        quiet.concat(faults), departures,
        `the motive gate does not judge ${motive} as it should`,
      )
    })
  }
  for (const [motive, tiers] of [
    ['A fix waits on #460.', ['#460']],
    ['Run it under --fix-suggestions.', ['--fix']],
    ['The check is Report-only.', ['Report-only']],
    ['Prose.\n\n```text\ncolor: #123456\n```\n', []],
    ['A newline is `&#10;` in a value.', []],
  ]) {
    it(`finds ${tiers.join(', ') || 'nothing'} in "${motive.slice(0, 20)}"`, function() {
      assert.deepStrictEqual(
        tiersOf(motive), tiers,
        `the motive gate does not read the tiers of "${motive}" as it should`,
      )
    })
  }
  for (const [what, held, departures] of [
    ['a tether naming no motive', [], ['blank-nested-if names no motive']],
    ['nothing in a tether its motive still needs', ['quiet.md'], []],
    ['a tether whose motive stands alone and departs otherwise', ['loud.md'], [
      'blank-nested-if: correct example 2 draws blank-nested-if',
      'blank-nested-if stands alone, so its entry goes',
    ]],
  ]) {
    it(`finds ${what}`, function() {
      assert.deepStrictEqual(
        unmooredOf(
          {'blank-nested-if': 'a row of the tether gate'},
          held.map((motive) => ({
            name: 'blank-nested-if',
            motive: fs.readFileSync(path.join(RESOURCES, motive), 'utf-8'),
          })),
        ),
        departures,
        `the tether gate does not judge ${what} as it should`,
      )
    })
  }
})
