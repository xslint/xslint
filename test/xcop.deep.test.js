/*
 * SPDX-FileCopyrightText: Copyright (c) 2025-2026 Max Trunnikov
 * SPDX-License-Identifier: MIT
 */

const {allFilesFrom, xml, yaml} = require('../src/helpers')
const path = require('path')
const assert = require('assert')
const fs = require('fs')
const os = require('os')
const {xcopped, cmdAvailable} = require('./helpers')

/**
 * Directory holding every test pack.
 * @type {string}
 */
const RESOURCES = path.resolve(__dirname, 'resources')

/**
 * Yaml packs holding inline XSL, auto-discovered from every `*-packs` directory
 * so a new pack directory is formatting-checked without being registered here.
 * @type {Array<string>}
 */
const PACKS = fs.readdirSync(RESOURCES)
  .filter((entry) => entry.endsWith('-packs'))
  .flatMap((dir) => allFilesFrom(path.resolve(RESOURCES, dir)))

/**
 * Whether xcop runs here, asked with the same command the tests run it by, so
 * the probe cannot answer a different question from theirs.
 * @type {boolean}
 */
const available = cmdAvailable('xcop', ['--version'], false)

/**
 * Packs whose fixture must carry what xcop rejects: an unused namespace, a
 * prefix named only by a list, an alias, a script, a text value template or
 * text, the no-break space of #643, the wider gaps of #881, the indentation a
 * nearer `xml:space` frees, an entity's internal subset. Each is the path a
 * pack stands at, and each is asserted (#553, #693, #984, #999, #1562).
 * @type {Array.<string>}
 */
const UNFORMATTED = [
  'count-packs/count-inside-an-entity.yaml',
  'count-packs/no-break-space-before-the-bracket.yaml',
  'double-slash-packs/double-slash-inside-an-entity.yaml',
  'import-packs/broken-href-holding-a-character-no-uri-holds.yaml',
  'import-packs/broken-href-holding-whitespace.yaml',
  'name-packs/no-break-space-before-the-bracket.yaml',
  'namespace-packs/all-prefixes-excluded-at-once.yaml',
  'namespace-packs/excluded-result-prefixes.yaml',
  'namespace-packs/namespace-a-cast-resolves-a-computed-name.yaml',
  'namespace-packs/namespace-a-cast-to-a-qname-by-its-uri.yaml',
  'namespace-packs/namespace-a-cast-to-a-qname-by-the-default-namespace.yaml',
  'namespace-packs/namespace-a-castable-resolves-a-computed-name.yaml',
  'namespace-packs/namespace-a-choice-writes-qualified-text.yaml',
  'namespace-packs/namespace-a-computed-assert-error-code.yaml',
  'namespace-packs/namespace-a-computed-attribute-name.yaml',
  'namespace-packs/namespace-a-computed-cdata-section-element.yaml',
  'namespace-packs/namespace-a-computed-element-name.yaml',
  'namespace-packs/namespace-a-computed-message-error-code.yaml',
  'namespace-packs/namespace-a-computed-name-after-a-fixed-prefix.yaml',
  'namespace-packs/namespace-a-computed-name-among-plain-ones.yaml',
  'namespace-packs/namespace-a-computed-name-behind-an-arrow.yaml',
  'namespace-packs/namespace-a-computed-name-given-a-namespace.yaml',
  'namespace-packs/namespace-a-computed-name-holding-no-colon.yaml',
  'namespace-packs/namespace-a-computed-name-joining-a-colon.yaml',
  'namespace-packs/namespace-a-computed-output-format.yaml',
  'namespace-packs/namespace-a-computed-output-method.yaml',
  'namespace-packs/namespace-a-computed-prefix-before-a-colon.yaml',
  'namespace-packs/namespace-a-computed-shadow-error-code.yaml',
  'namespace-packs/namespace-a-computed-shadow-name.yaml',
  'namespace-packs/namespace-a-computed-suppressed-element.yaml',
  'namespace-packs/namespace-a-computed-value-other-than-a-name.yaml',
  'namespace-packs/namespace-a-condition-writes-qualified-text.yaml',
  'namespace-packs/namespace-a-dynamic-closure-reads-its-scope.yaml',
  'namespace-packs/namespace-a-dynamic-evaluate-behind-an-arrow.yaml',
  'namespace-packs/namespace-a-dynamic-evaluate-in-a-pattern.yaml',
  'namespace-packs/namespace-a-dynamic-evaluate-in-a-value-template.yaml',
  'namespace-packs/namespace-a-dynamic-evaluate-reads-its-scope.yaml',
  'namespace-packs/namespace-a-dynamic-map-reads-its-scope.yaml',
  'namespace-packs/namespace-a-dynamic-max-reads-its-scope.yaml',
  'namespace-packs/namespace-a-dynamic-min-reads-its-scope.yaml',
  'namespace-packs/namespace-a-dynamic-sum-reads-its-scope.yaml',
  'namespace-packs/namespace-a-fixed-name-given-to-a-resolving-function.yaml',
  'namespace-packs/namespace-a-fixed-or-other-cast-and-template.yaml',
  'namespace-packs/namespace-a-function-lookup-fetches-a-resolving-function.yaml',
  'namespace-packs/namespace-a-function-lookup-names-a-prefixed-resolving-function.yaml',
  'namespace-packs/namespace-a-function-lookup-names-a-resolving-function.yaml',
  'namespace-packs/namespace-a-function-lookup-of-a-built-name.yaml',
  'namespace-packs/namespace-a-function-lookup-of-a-name-short-of-an-argument.yaml',
  'namespace-packs/namespace-a-host-holds-qualified-text.yaml',
  'namespace-packs/namespace-a-literal-result-element-writes-qualified-text.yaml',
  'namespace-packs/namespace-a-name-resolving-function-reference.yaml',
  'namespace-packs/namespace-a-named-template-writes-qualified-text.yaml',
  'namespace-packs/namespace-a-qname-constructor-resolves-a-computed-name.yaml',
  'namespace-packs/namespace-a-saxon-6-script-implements-a-prefix.yaml',
  'namespace-packs/namespace-a-saxon-evaluate-reads-its-scope.yaml',
  'namespace-packs/namespace-a-saxon-evaluate-reference.yaml',
  'namespace-packs/namespace-a-saxon-expression-reads-its-scope.yaml',
  'namespace-packs/namespace-a-saxon-script-implements-a-prefix.yaml',
  'namespace-packs/namespace-a-script-of-another-namespace.yaml',
  'namespace-packs/namespace-a-shadow-exclusion-on-a-literal.yaml',
  'namespace-packs/namespace-a-shadow-exclusion.yaml',
  'namespace-packs/namespace-a-shadow-extension.yaml',
  'namespace-packs/namespace-a-simplified-stylesheet-carries.yaml',
  'namespace-packs/namespace-a-variable-holds-qualified-text.yaml',
  'namespace-packs/namespace-a-xalan-component-names-a-prefix.yaml',
  'namespace-packs/namespace-a-xalan-evaluate-reads-its-scope.yaml',
  'namespace-packs/namespace-accumulator-after-resolves-a-computed-name.yaml',
  'namespace-packs/namespace-accumulator-before-resolves-a-computed-name.yaml',
  'namespace-packs/namespace-all-excluded-in-xslt-1.yaml',
  'namespace-packs/namespace-an-element-holding-an-embedded-root-declares-unused.yaml',
  'namespace-packs/namespace-an-element-holding-an-embedded-root-excludes-all.yaml',
  'namespace-packs/namespace-an-embedded-root-declares-and-the-output-carries.yaml',
  'namespace-packs/namespace-an-embedded-root-declares-beside-one-the-output-carries.yaml',
  'namespace-packs/namespace-an-embedded-root-declares-unused.yaml',
  'namespace-packs/namespace-an-evaluate-of-another-namespace.yaml',
  'namespace-packs/namespace-an-exslt-function-carries-in-xslt-1.yaml',
  'namespace-packs/namespace-an-exslt-function-holds-in-xslt-2.yaml',
  'namespace-packs/namespace-an-exslt-script-implements-a-prefix.yaml',
  'namespace-packs/namespace-an-extension-below-the-root-in-xslt-1.yaml',
  'namespace-packs/namespace-an-extension-declared-below-the-root.yaml',
  'namespace-packs/namespace-an-extension-on-a-root-in-xslt-1.yaml',
  'namespace-packs/namespace-an-lxslt-component-names-a-prefix.yaml',
  'namespace-packs/namespace-an-msxsl-script-implements-a-prefix.yaml',
  'namespace-packs/namespace-an-xsl-evaluate-given-a-context.yaml',
  'namespace-packs/namespace-an-xsl-evaluate-given-the-stylesheet.yaml',
  'namespace-packs/namespace-an-xsl-evaluate-in-xslt-2.yaml',
  'namespace-packs/namespace-an-xsl-evaluate-inside-the-stylesheet.yaml',
  'namespace-packs/namespace-an-xsl-evaluate-reads-its-scope.yaml',
  'namespace-packs/namespace-an-xsl-script-implements-a-prefix.yaml',
  'namespace-packs/namespace-another-document-is-read.yaml',
  'namespace-packs/namespace-beside-a-malformed-expression.yaml',
  'namespace-packs/namespace-element-available-resolves-a-computed-name.yaml',
  'namespace-packs/namespace-excluded-around-every-literal.yaml',
  'namespace-packs/namespace-format-date-resolves-a-computed-calendar.yaml',
  'namespace-packs/namespace-format-dateTime-resolves-a-computed-calendar.yaml',
  'namespace-packs/namespace-format-number-resolves-a-computed-name.yaml',
  'namespace-packs/namespace-format-time-resolves-a-computed-calendar.yaml',
  'namespace-packs/namespace-function-available-resolves-a-computed-name.yaml',
  'namespace-packs/namespace-key-resolves-a-computed-name.yaml',
  'namespace-packs/namespace-no-literal-element-carries.yaml',
  'namespace-packs/namespace-prose-and-unwritten-text-name-no-prefix.yaml',
  'namespace-packs/namespace-system-property-resolves-a-computed-name.yaml',
  'namespace-packs/namespace-the-host-of-an-embedded-root-excludes-all.yaml',
  'namespace-packs/namespace-the-output-carries.yaml',
  'namespace-packs/namespace-the-stylesheet-lends-its-base.yaml',
  'namespace-packs/namespace-the-stylesheet-lists-its-prefixes.yaml',
  'namespace-packs/namespace-the-stylesheet-read-as-data.yaml',
  'namespace-packs/namespace-the-stylesheet-reads-its-base-uri.yaml',
  'namespace-packs/namespace-the-stylesheet-reads-itself-through-doc.yaml',
  'namespace-packs/namespace-the-stylesheet-reads-itself.yaml',
  'namespace-packs/namespace-the-stylesheet-resolves-a-name-against-itself.yaml',
  'namespace-packs/namespace-the-stylesheet-resolves-a-prefix.yaml',
  'namespace-packs/namespace-top-level-data-holds-qualified-text.yaml',
  'namespace-packs/namespace-two-embedded-roots-declare-unused.yaml',
  'namespace-packs/namespace-type-available-resolves-a-computed-name.yaml',
  'namespace-packs/prefix-behind-a-minus.yaml',
  'namespace-packs/prefix-ending-another-prefix.yaml',
  'namespace-packs/prefix-in-a-text-value-template.yaml',
  'namespace-packs/prefixes-an-alias-names.yaml',
  'namespace-packs/redundant-namespace-declarations.yaml',
  'namespace-packs/spaced-namespace-declarations.yaml',
  'redundant-boolean-call-packs/no-break-space-before-the-bracket.yaml',
  'redundant-double-negation-packs/no-break-space-before-the-bracket.yaml',
  'result-namespace-packs/prefix-an-alias-writes-in-a-named-template-in-xslt-1-stays.yaml',
  'result-namespace-packs/prefix-an-alias-writes-in-an-xsl-otherwise-in-xslt-1-stays.yaml',
  'result-namespace-packs/prefix-an-alias-writes-in-an-xsl-text-in-xslt-1-stays.yaml',
  'result-namespace-packs/prefix-an-alias-writes-in-an-xsl-when-stays.yaml',
  'result-namespace-packs/prefix-another-namespace-written-in-a-variable-leaks.yaml',
  'result-namespace-packs/prefix-ending-another-names-nothing.yaml',
  'result-namespace-packs/prefix-in-a-text-value-template-leaks.yaml',
  'result-namespace-packs/prefix-written-in-a-variable-a-text-value-template-holds-stays.yaml',
  'string-length-packs/no-break-space-before-the-bracket.yaml',
  'template-packs/a-key-name-after-a-no-break-space.yaml',
  'translate-packs/no-break-space-before-the-bracket.yaml',
  'xpath-packs/a-blank-name-on-every-element.yaml',
  'xpath-packs/an-href-that-holds-only-whitespace.yaml',
  'xpath-packs/blank-nested-if-cancelled-preserve.yaml',
  'xpath-packs/blank-nested-if-in-a-wider-gap.yaml',
  'xpath-packs/empty-content-in-instructions-in-a-wider-gap.yaml',
  'xpath-packs/empty-fallback-in-a-wider-gap.yaml',
  'xpath-packs/malformed-version-in-stylesheet-in-a-wider-gap.yaml',
  'xpath-packs/setting-value-of-variable-cancelled-preserve.yaml',
  'xpath-packs/setting-value-of-variable-incorrectly-in-a-wider-gap.yaml',
  'xpath-packs/text-outside-an-entity-reference.yaml',
  'xpath-packs/text-outside-xsl-text-beside-a-cdata-section.yaml',
  'xpath-packs/text-outside-xsl-text-broken-by-a-reference.yaml',
  'xpath-packs/text-outside-xsl-text-held-tight.yaml',
  'xpath-packs/text-outside-xsl-text-in-a-wider-gap.yaml',
  'xpath-packs/variable-or-param-preserved-inert-content.yaml',
  'xpath-packs/variable-or-param-with-select-and-content-in-a-wider-gap.yaml',
]

/**
 * Where a pack stands, as `UNFORMATTED` names one and as its fixtures are
 * written out: the path under `test/resources`, spelled with the separator a
 * name here is spelled with whatever the platform uses on disk.
 * @param {string} pack - Absolute path of the pack
 * @return {string} - Its path relative to the resources directory
 */
const stands = function(pack) {
  return path.relative(RESOURCES, pack).split(path.sep).join('/')
}

/**
 * Where the fixtures are written. It is a temporary directory, not the suite's
 * own, because a scratch file inside the working tree is a hazard and not only
 * a mess: `should test default directory` lints the repository, so a file this
 * suite creates and deletes under `test/` can vanish from beneath that walk and
 * take its file count with it (#687).
 * @type {string}
 */
const SCRATCH = fs.mkdtempSync(path.join(os.tmpdir(), 'xslint-xcop-'))

/**
 * Every fixture, written out before the first assertion: the pack it came
 * from, its index inside that pack, and the file now holding it. All on disk
 * up front so xcop is asked about the whole set at once, each under a
 * directory named for its own pack's, since two packs may share a basename and
 * six do (#693). The ones `UNFORMATTED` names are written with the rest.
 * @type {Array.<{pack: string, index: number, file: string}>}
 */
const FIXTURES = PACKS.flatMap((pack) => {
  const yml = yaml.parsedFromFile(pack)
  const held = path.join(SCRATCH, path.dirname(stands(pack)))
  fs.mkdirSync(held, {recursive: true})
  return (yml.inputs || [yml.input]).map((input, index) => {
    const file = path.join(held, `${path.basename(pack, '.yaml')}-${index}.xsl`)
    fs.writeFileSync(file, `${xml.parsedFromString(input)}\n`)
    return {
      pack: stands(pack),
      index: index,
      file: file,
      formatted: !UNFORMATTED.includes(stands(pack)),
    }
  })
})

if (!available) {
  console.warn(
    'xcop does not run here, so its fixtures are pending, not passing',
  )
}

/**
 * What xcop made of each of them, which every assertion below reads its own
 * verdict out of.
 * @type {Map.<string, {good: boolean, refused: boolean, said: string}>}
 */
let verdicts = new Map()
if (available) {
  verdicts = xcopped(SCRATCH, FIXTURES.map((fixture) => fixture.file))
}

/**
 * The two committed stylesheets a mixed directory is built out of: one xcop
 * accepts and one it refuses. They are files under `test/resources` rather
 * than strings here, the way every test stylesheet in this repository is, and
 * the refused one is excluded from the repo-wide sweep in the xcop workflow —
 * being written the way xcop refuses is the whole of what it is for.
 * @type {string}
 */
const SOUND = path.resolve(RESOURCES, 'xcop', 'sound.xsl')

/**
 * The one it refuses, whose content is the same stylesheet on one line.
 * @type {string}
 */
const REFUSED = path.resolve(RESOURCES, 'xcop', 'refused.xsl')

/**
 * A directory of three stylesheets, the middle one written the way xcop
 * refuses, so a run over the directory stops before it reaches the third. They
 * are named so that they sort in that order, xcop globbing what a directory
 * holds and sorting it.
 * @return {{dir: string, files: Array.<string>}} - The directory and its three
 *  stylesheets, in the order xcop reads them
 */
const mixed = function() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xslint-mixed-'))
  return {
    dir: dir,
    files: [
      {name: 'alpha', from: SOUND},
      {name: 'beta', from: REFUSED},
      {name: 'gamma', from: SOUND},
    ].map((one) => {
      const file = path.join(dir, `${one.name}.xsl`)
      fs.copyFileSync(one.from, file)
      return file
    }),
  }
}

describe('xcop', function() {
  it('judges a stylesheet standing behind one it refuses', function() {
    if (!available) {
      this.skip()
    }
    const held = mixed()
    assert.ok(
      xcopped(held.dir, held.files).get(held.files[2]).good,
      [
        'xcop stopped at the stylesheet it refuses and never reached the sound',
        'one behind it, so that one failed for a neighbour fault and with a',
        'message naming neither — 204 tests at once, and the one real',
        'complaint printed by nobody (#694)',
      ].join(' '),
    )
  })
  it('says what xcop said of a stylesheet it refuses', function() {
    if (!available) {
      this.skip()
    }
    const held = mixed()
    assert.ok(
      xcopped(held.dir, held.files).get(held.files[1]).said.includes(
        held.files[1],
      ),
      [
        'the verdict on a refused stylesheet does not name it, so a run reports',
        'that something is wrong without saying what or where (#694)',
      ].join(' '),
    )
  })
  it('names a pack that is there in every unformatted entry', function() {
    assert.deepEqual(
      UNFORMATTED.filter(
        (entry) => !PACKS.some((pack) => stands(pack) === entry),
      ),
      [],
      [
        'an entry naming no pack excludes nothing, and stands ready to exclude',
        'whatever takes the name next: a pack renamed or deleted leaves one',
        'behind and nothing else says so',
      ].join(' '),
    )
  })
  it('writes each fixture to a file of its own', function() {
    assert.equal(
      new Set(FIXTURES.map((fixture) => fixture.file)).size,
      FIXTURES.length,
      [
        'two fixtures share a path, so one overwrote the other and two',
        'assertions read one verdict while the fixture that lost is checked',
        'by nobody (#693)',
      ].join(' '),
    )
  })
  FIXTURES.filter((fixture) => fixture.formatted).forEach((fixture) => {
    it(`should find 0 xcop errors in xsl #${fixture.index} of ${fixture.pack}`, function() {
      if (!available) {
        this.skip()
      }
      assert.ok(
        verdicts.get(fixture.file).good,
        [
          `xcop refused xsl #${fixture.index} of ${fixture.pack}, and said:\n`,
          verdicts.get(fixture.file).said,
        ].join(''),
      )
    })
  })
  FIXTURES.filter((fixture) => !fixture.formatted).forEach((fixture) => {
    it(`should still need the exemption of xsl #${fixture.index} of ${fixture.pack}`, function() {
      if (!available) {
        this.skip()
      }
      assert.ok(
        !verdicts.get(fixture.file).good,
        [
          `xcop accepts xsl #${fixture.index} of ${fixture.pack}, so its entry`,
          'in UNFORMATTED exempts a fixture that needs no exemption and hides',
          'whatever it may come to hold: drop the entry',
        ].join(' '),
      )
    })
  })
})
