/*
 * SPDX-FileCopyrightText: Copyright (c) 2025-2026 Max Trunnikov
 * SPDX-License-Identifier: MIT
 */

const {runXslint, xslintStreams} = require('./helpers')
const {xml} = require('../src/helpers')
const {lint, suffixed} = require('../src/xslint')
const assert = require('assert')
const fs = require('fs')
const os = require('os')
const path = require('path')

/**
 * Read one of the committed fix fixtures.
 * @param {string} name - Fixture base name
 * @return {string} - The fixture's content
 */
const fixture = function(name) {
  return fs.readFileSync(
    path.resolve(__dirname, 'resources', 'fix', name),
    'utf-8',
  )
}

/**
 * A committed fix fixture with every line ended the way a row names, or as
 * committed where the row names no ending. A row naming a function hands the
 * fixture to it instead, for endings no single string spells (#1596).
 * @param {{ending: ((string|function(string): string)|undefined)}} row - A row
 * @param {string} name - Fixture base name
 * @return {string} - The fixture's content in the row's line endings
 */
const ended = function(row, name) {
  const text = fixture(name)
  let spelled = text.split('\n').join(row.ending ?? '\n')
  if (typeof row.ending === 'function') {
    spelled = row.ending(text)
  }
  return spelled
}

/**
 * Copy the given content into a fresh temporary file, so a fixing run never
 * mutates the committed fixture, and return its path.
 * @param {string} content - Stylesheet to seed the file with
 * @return {string} - Path of the temporary stylesheet
 */
const scratch = function(content) {
  const file = path.join(
    fs.mkdtempSync(path.join(os.tmpdir(), 'xslint-fix-')),
    'sheet.xsl',
  )
  fs.writeFileSync(file, content)
  return file
}

/**
 * What marks the stylesheet a fixing run is expected to write. It stands in
 * front of the suffix rather than being one, so the sweep below reads it under
 * either spelling of a name: spelled whole as `.fixed.xsl` it is a composite,
 * which the gate on that suffix walked past while it was anchored (#924).
 * @type {string}
 */
const FIXED = '.fixed.'

/**
 * Every rewritten stylesheet the fixer is expected to produce. A fix spliced
 * with a stale offset eats whatever sits at the tail of its span — an
 * attribute's closing quote, most often — so each of these is parsed back to
 * prove the fixer left valid XML behind.
 * @type {Array.<string>}
 */
const REWRITTEN = fs
  .readdirSync(path.resolve(__dirname, 'resources', 'fix'))
  .filter((name) => suffixed(name) && name.includes(FIXED))

/**
 * Cases where a flag rewrites the `before` fixture into the `after` one, under
 * the configuration a row names beside it, or none (#1172), both read in the
 * line ending a row names (#1527).
 * @type {Array.<{name: string, flag: string, before: string, after: string,
 *  config: (string|undefined),
 *  ending: ((string|function(string): string)|undefined)}>}
 */
const APPLIED = [
  {
    name: 'should collapse redundant whitespace in place with --fix',
    flag: '--fix',
    before: 'redundant-whitespace.xsl',
    after: 'redundant-whitespace.fixed.xsl',
  },
  {
    name: 'should abbreviate verbose axes in place with --fix',
    flag: '--fix',
    before: 'unabbreviated-axis.xsl',
    after: 'unabbreviated-axis.fixed.xsl',
  },
  {
    name: 'should abbreviate an axis in a wrapped value with --fix',
    flag: '--fix',
    before: 'unabbreviated-axis-in-a-wrapped-value.xsl',
    after: 'unabbreviated-axis-in-a-wrapped-value.fixed.xsl',
  },
  {
    name: [
      'should spell out the pairs a configuration prefers verbose, and',
      'abbreviate the rest, with --fix',
    ].join(' '),
    flag: '--fix',
    config: 'unabbreviated-axis-spelled-out.yml',
    before: 'unabbreviated-axis-spelled-out.xsl',
    after: 'unabbreviated-axis-spelled-out.fixed.xsl',
  },
  {
    name: [
      'should delete a redundant namespace declaration with',
      '--fix-suggestions',
    ].join(' '),
    flag: '--fix-suggestions',
    before: 'redundant-namespace-declarations.xsl',
    after: 'redundant-namespace-declarations.fixed.xsl',
  },
  {
    name: [
      'should keep a namespace an element excluded by use-when names with',
      '--fix-suggestions',
    ].join(' '),
    flag: '--fix-suggestions',
    before: 'redundant-namespace-declarations-an-excluded-element-spells.xsl',
    after: 'redundant-namespace-declarations-an-excluded-element-spells.fixed.xsl',
  },
  {
    name: [
      'should delete a redundant namespace declaration of an embedded',
      'stylesheet with --fix-suggestions',
    ].join(' '),
    flag: '--fix-suggestions',
    before: 'redundant-namespace-declarations-embedded.xsl',
    after: 'redundant-namespace-declarations-embedded.fixed.xsl',
  },
  {
    name: [
      'should drop the redundant leading slashes of a match with',
      '--fix-suggestions',
    ].join(' '),
    flag: '--fix-suggestions',
    before: 'starts-with-double-slash.xsl',
    after: 'starts-with-double-slash.fixed.xsl',
  },
  {
    name: 'should collapse a pattern leading gap, and no more, with plain --fix',
    flag: '--fix',
    before: 'starts-with-double-slash.xsl',
    after: 'starts-with-double-slash.safely-fixed.xsl',
  },
  {
    name: [
      'should drop the redundant leading slashes of a key, and of no',
      'other pattern of a 3.0 sheet, with --fix',
    ].join(' '),
    flag: '--fix',
    before: 'starts-with-double-slash-outside-a-template.xsl',
    after: 'starts-with-double-slash-outside-a-template.fixed.xsl',
  },
  {
    name: [
      'should drop the redundant leading slashes of every pattern but a',
      'match of a 1.0 sheet with --fix',
    ].join(' '),
    flag: '--fix',
    before: 'starts-with-double-slash-in-xslt-1.xsl',
    after: 'starts-with-double-slash-in-xslt-1.fixed.xsl',
  },
  {
    name: [
      'should drop the leading slashes of every branch of one pattern,',
      'and of no branch of a template, with --fix',
    ].join(' '),
    flag: '--fix',
    before: 'double-slash-opening-a-branch.xsl',
    after: 'double-slash-opening-a-branch.fixed.xsl',
  },
  {
    name: 'should delete a redundant include with --fix-suggestions',
    flag: '--fix-suggestions',
    before: 'repeated-include.xsl',
    after: 'repeated-include.fixed.xsl',
  },
  {
    name: 'should delete a redundant import with --fix-suggestions',
    flag: '--fix-suggestions',
    before: 'redundant-import.xsl',
    after: 'redundant-import.fixed.xsl',
  },
  {
    name: [
      'should delete four of five duplicate imports with',
      '--fix-suggestions',
    ].join(' '),
    flag: '--fix-suggestions',
    before: 'redundant-import-many.xsl',
    after: 'redundant-import-many.fixed.xsl',
  },
  {
    name: [
      'should keep the higher-precedence duplicate import with',
      '--fix-suggestions',
    ].join(' '),
    flag: '--fix-suggestions',
    before: 'redundant-import-between.xsl',
    after: 'redundant-import-between.fixed.xsl',
  },
  {
    name: [
      'should delete a duplicate import spelled every way XML allows,',
      'with --fix-suggestions',
    ].join(' '),
    flag: '--fix-suggestions',
    before: 'redundant-import-spelled-every-way.xsl',
    after: 'redundant-import-spelled-every-way.fixed.xsl',
  },
  {
    name: 'should unwrap the node-set extension with --fix',
    flag: '--fix',
    before: 'use-node-set-extension.xsl',
    after: 'use-node-set-extension.fixed.xsl',
  },
  {
    name: [
      'should unwrap a node-set around a union, a path and a brace,',
      'bracketing what binds looser than a step, with --fix',
    ].join(' '),
    flag: '--fix',
    before: 'node-set-with-a-loose-argument.xsl',
    after: 'node-set-with-a-loose-argument.fixed.xsl',
  },
  {
    name: [
      'should rewrite double negations to the bare argument wherever a',
      'truth alone is taken, with --fix',
    ].join(' '),
    flag: '--fix',
    before: 'redundant-double-negation.xsl',
    after: 'redundant-double-negation.fixed.xsl',
  },
  {
    name: [
      'should rewrite a double negation standing in an operand, an if and',
      'a satisfies, bracketing the loose argument, with --fix',
    ].join(' '),
    flag: '--fix',
    before: 'double-negation-in-a-boolean-context.xsl',
    after: 'double-negation-in-a-boolean-context.fixed.xsl',
  },
  {
    name: 'should strip a boolean() wrapping a whole test with --fix',
    flag: '--fix',
    before: 'redundant-boolean-call.xsl',
    after: 'redundant-boolean-call.fixed.xsl',
  },
  {
    name: [
      'should strip a boolean() standing in a not(), an operand and a',
      'satisfies, bracketing the loose argument, with --fix',
    ].join(' '),
    flag: '--fix',
    before: 'boolean-call-in-a-boolean-context.xsl',
    after: 'boolean-call-in-a-boolean-context.fixed.xsl',
  },
  {
    name: [
      'should rewrite the xsl:use-when of a simplified stylesheet',
      'with --fix',
    ].join(' '),
    flag: '--fix',
    before: 'use-when-on-a-literal-result-element.xsl',
    after: 'use-when-on-a-literal-result-element.fixed.xsl',
  },
  {
    name: 'should shorten positional predicates with --fix',
    flag: '--fix',
    before: 'predicate-position-literal.xsl',
    after: 'predicate-position-literal.fixed.xsl',
  },
  {
    name: [
      'should shorten a positional predicate spelled with eq, keeping',
      'the padding and the prefix, with --fix',
    ].join(' '),
    flag: '--fix',
    before: 'predicate-position-in-a-value-comparison.xsl',
    after: 'predicate-position-in-a-value-comparison.fixed.xsl',
  },
  {
    name: 'should rewrite a count comparison to exists/empty with --fix',
    flag: '--fix',
    before: 'count-compared-to-zero.xsl',
    after: 'count-compared-to-zero.fixed.xsl',
  },
  {
    name: [
      'should rewrite a count comparison to boolean/not/bare on 1.0',
      'with --fix',
    ].join(' '),
    flag: '--fix',
    before: 'count-in-xslt-1-0.xsl',
    after: 'count-in-xslt-1-0.fixed.xsl',
  },
  {
    name: 'should rewrite an entity-encoded count comparison with --fix',
    flag: '--fix',
    before: 'count-entity-comparison.xsl',
    after: 'count-entity-comparison.fixed.xsl',
  },
  {
    name: [
      'should rewrite a count comparison shifted by an earlier entity',
      'with --fix',
    ].join(' '),
    flag: '--fix',
    before: 'count-shifted-comparison.xsl',
    after: 'count-shifted-comparison.fixed.xsl',
  },
  {
    name: [
      'should rewrite a count comparison inside an attribute value',
      'template, leaving the output text of the same line alone, with --fix',
    ].join(' '),
    flag: '--fix',
    before: 'count-in-result-attribute.xsl',
    after: 'count-in-result-attribute.fixed.xsl',
  },
  {
    name: [
      'should rewrite both count comparisons of one attribute value, the',
      'second shifted by the entity in the first, with --fix',
    ].join(' '),
    flag: '--fix',
    before: 'count-in-attribute-value-templates.xsl',
    after: 'count-in-attribute-value-templates.fixed.xsl',
  },
  {
    name: [
      'should rewrite a count comparison inside a text value template',
      'with --fix',
    ].join(' '),
    flag: '--fix',
    before: 'count-in-text-value-template.xsl',
    after: 'count-in-text-value-template.fixed.xsl',
  },
  {
    name: 'should keep the widest of the fixes that overlap with --fix',
    flag: '--fix',
    before: 'overlapping-fixes.xsl',
    after: 'overlapping-fixes.fixed.xsl',
  },
  {
    name: 'should unwrap both of two nested double negations in one --fix run',
    flag: '--fix',
    before: 'nested-double-negation.xsl',
    after: 'nested-double-negation.fixed.xsl',
  },
  {
    name: [
      'should rewrite a string-length comparison to != / = with',
      '--fix-suggestions',
    ].join(' '),
    flag: '--fix-suggestions',
    before: 'string-length-compared-to-zero.xsl',
    after: 'string-length-compared-to-zero.fixed.xsl',
  },
  {
    name: [
      'should rewrite a string-length comparison to ne / eq where that',
      'is the class it was written in, with --fix-suggestions',
    ].join(' '),
    flag: '--fix-suggestions',
    before: 'string-length-in-a-value-comparison.xsl',
    after: 'string-length-in-a-value-comparison.fixed.xsl',
  },
  {
    name: [
      'should rewrite a name comparison to a node test with',
      '--fix-suggestions',
    ].join(' '),
    flag: '--fix-suggestions',
    before: 'name-compared-to-string.xsl',
    after: 'name-compared-to-string.fixed.xsl',
  },
  {
    name: [
      'should declare the namespaced version on a simplified stylesheet',
      'with --fix-suggestions',
    ].join(' '),
    flag: '--fix-suggestions',
    before: 'missing-version-in-simplified-stylesheet.xsl',
    after: 'missing-version-in-simplified-stylesheet.fixed.xsl',
  },
  {
    name: [
      'should spell the version with the prefix the document binds with',
      '--fix-suggestions',
    ].join(' '),
    flag: '--fix-suggestions',
    before: 'missing-version-with-an-unusual-prefix.xsl',
    after: 'missing-version-with-an-unusual-prefix.fixed.xsl',
  },
  {
    name: [
      'should rewrite a translate case fold to lower/upper-case with',
      '--fix-suggestions',
    ].join(' '),
    flag: '--fix-suggestions',
    before: 'translate-for-case.xsl',
    after: 'translate-for-case.fixed.xsl',
  },
  {
    name: 'should exclude a leaking prefix with --fix-suggestions',
    flag: '--fix-suggestions',
    before: 'leaking-result-namespace.xsl',
    after: 'leaking-result-namespace.fixed.xsl',
  },
  {
    name: [
      'should append to an existing exclude-result-prefixes with',
      '--fix-suggestions',
    ].join(' '),
    flag: '--fix-suggestions',
    before: 'leaking-result-namespace-appended.xsl',
    after: 'leaking-result-namespace-appended.fixed.xsl',
  },
  {
    name: [
      'should exclude a leaking prefix of a simplified stylesheet in the XSLT',
      'namespace with --fix-suggestions',
    ].join(' '),
    flag: '--fix-suggestions',
    before: 'leaking-result-namespace-simplified.xsl',
    after: 'leaking-result-namespace-simplified.fixed.xsl',
  },
  {
    name: [
      'should exclude a leaking prefix on the embedded stylesheet with',
      '--fix-suggestions',
    ].join(' '),
    flag: '--fix-suggestions',
    before: 'leaking-result-namespace-embedded.xsl',
    after: 'leaking-result-namespace-embedded.fixed.xsl',
  },
  {
    name: [
      'should exclude each leaking prefix on the embedded stylesheet it leaks',
      'from with --fix-suggestions',
    ].join(' '),
    flag: '--fix-suggestions',
    before: 'leaking-result-namespace-embedded-roots.xsl',
    after: 'leaking-result-namespace-embedded-roots.fixed.xsl',
  },
  {
    name: [
      'should exclude a prefix leaking past an extension list on a host with',
      '--fix-suggestions',
    ].join(' '),
    flag: '--fix-suggestions',
    before: 'leaking-result-namespace-a-host-extension-list.xsl',
    after: 'leaking-result-namespace-a-host-extension-list.fixed.xsl',
  },
  {
    name: [
      'should exclude on the root a prefix a 1.0 literal result element',
      'excludes alone with --fix-suggestions',
    ].join(' '),
    flag: '--fix-suggestions',
    before: 'leaking-result-namespace-a-literal-exclusion-in-xslt-1.xsl',
    after: 'leaking-result-namespace-a-literal-exclusion-in-xslt-1.fixed.xsl',
  },
  {
    name: [
      'should exclude a prefix whose namespace another prefix names an element',
      'with --fix-suggestions',
    ].join(' '),
    flag: '--fix-suggestions',
    before: 'leaking-result-namespace-an-alias-names-an-element.xsl',
    after: 'leaking-result-namespace-an-alias-names-an-element.fixed.xsl',
  },
  {
    name: [
      'should rewrite a boolean-constant test to true()/false() with',
      '--fix-suggestions',
    ].join(' '),
    flag: '--fix-suggestions',
    before: 'incorrect-use-of-boolean-constants.xsl',
    after: 'incorrect-use-of-boolean-constants.fixed.xsl',
  },
  {
    name: [
      'should rewrite a boolean-constant test in the shadow spelling with',
      '--fix-suggestions',
    ].join(' '),
    flag: '--fix-suggestions',
    before: 'incorrect-use-of-boolean-constants-in-shadow-form.xsl',
    after: 'incorrect-use-of-boolean-constants-in-shadow-form.fixed.xsl',
  },
  {
    name: 'should prepend $ to a bare variable name with --fix-suggestions',
    flag: '--fix-suggestions',
    before: 'confusing-variable-and-node.xsl',
    after: 'confusing-variable-and-node.fixed.xsl',
  },
  {
    name: [
      'cannot prepend $ to a bare name a computed local name may veil with',
      '--fix-suggestions',
    ].join(' '),
    flag: '--fix-suggestions',
    before: 'a-computed-name-veiling-a-global.xsl',
    after: 'a-computed-name-veiling-a-global.fixed.xsl',
  },
  {
    name: [
      'cannot prepend $ to a bare name a local parameter hides a variable',
      'from with --fix-suggestions',
    ].join(' '),
    flag: '--fix-suggestions',
    before: 'a-local-parameter-hiding-a-global.xsl',
    after: 'a-local-parameter-hiding-a-global.fixed.xsl',
  },
  {
    name: [
      'cannot prepend $ to a bare name a variable bound by content hides a',
      'variable from with --fix-suggestions',
    ].join(' '),
    flag: '--fix-suggestions',
    before: 'a-content-bound-variable-hiding-a-global.xsl',
    after: 'a-content-bound-variable-hiding-a-global.fixed.xsl',
  },
  {
    name: [
      'cannot prepend $ to a bare name a computed parameter name may veil',
      'with --fix-suggestions',
    ].join(' '),
    flag: '--fix-suggestions',
    before: 'a-computed-name-parameter-veiling-a-global.xsl',
    after: 'a-computed-name-parameter-veiling-a-global.fixed.xsl',
  },
  {
    name: [
      'should rewrite a value however its attribute is spelled with',
      '--fix-suggestions',
    ].join(' '),
    flag: '--fix-suggestions',
    before: 'spaced-attribute.xsl',
    after: 'spaced-attribute.fixed.xsl',
  },
  {
    name: [
      'should delete a select whose value holds a numeric entity with',
      '--fix-suggestions',
    ].join(' '),
    flag: '--fix-suggestions',
    before: 'variable-with-select-holding-a-numeric-entity.xsl',
    after: 'variable-with-select-holding-a-numeric-entity.fixed.xsl',
  },
  {
    name: 'should keep every entity a rewritten value carries with --fix',
    flag: '--fix',
    before: 'entity-in-a-rewritten-value.xsl',
    after: 'entity-in-a-rewritten-value.fixed.xsl',
  },
  {
    name: [
      'should append to a spaced exclude-result-prefixes with',
      '--fix-suggestions',
    ].join(' '),
    flag: '--fix-suggestions',
    before: 'spaced-excluded-prefixes.xsl',
    after: 'spaced-excluded-prefixes.fixed.xsl',
  },
  {
    name: 'should wrap loose text in xsl:text with --fix-suggestions',
    flag: '--fix-suggestions',
    before: 'text-outside-xsl-text.xsl',
    after: 'text-outside-xsl-text.fixed.xsl',
  },
  {
    name: 'should wrap loose text under the prefix the document binds',
    flag: '--fix-suggestions',
    before: 'text-outside-xsl-text-under-another-prefix.xsl',
    after: 'text-outside-xsl-text-under-another-prefix.fixed.xsl',
  },
  {
    name: 'should wrap loose text of a CRLF file in CRLF line endings',
    flag: '--fix-suggestions',
    ending: '\r\n',
    before: 'text-outside-xsl-text-across-lines.xsl',
    after: 'text-outside-xsl-text-across-lines.fixed.xsl',
  },
  {
    name: [
      'should wrap loose text spelling no line ending of its own in the',
      'endings of a CRLF file',
    ].join(' '),
    flag: '--fix-suggestions',
    ending: '\r\n',
    before: 'text-outside-xsl-text-spelling-no-ending.xsl',
    after: 'text-outside-xsl-text-spelling-no-ending.fixed.xsl',
  },
  {
    name: [
      'should wrap loose text keeping each line ending a mixed CRLF and',
      'LF file spells',
    ].join(' '),
    flag: '--fix-suggestions',
    ending: (text) => text
      .replace(/\n/g, '\r\n')
      .replace('two\r\n', 'two\n'),
    before: 'text-outside-xsl-text-mixed-endings.xsl',
    after: 'text-outside-xsl-text-mixed-endings.fixed.xsl',
  },
  {
    name: 'should apply a suggestion with --fix-suggestions',
    flag: '--fix-suggestions',
    before: 'using-disable-output-escaping.xsl',
    after: 'using-disable-output-escaping.fixed.xsl',
  },
  {
    name: 'should switch an xml output method to html with --fix-suggestions',
    flag: '--fix-suggestions',
    before: 'output-method-xml.xsl',
    after: 'output-method-xml.fixed.xsl',
  },
  {
    name: 'should declare a missing version with --fix-suggestions',
    flag: '--fix-suggestions',
    before: 'missing-version-in-stylesheet.xsl',
    after: 'missing-version-in-stylesheet.fixed.xsl',
  },
  {
    name: [
      'should declare a missing version on a stylesheet embedded below',
      'the document element with --fix-suggestions',
    ].join(' '),
    flag: '--fix-suggestions',
    before: 'an-embedded-stylesheet-missing-its-version.xsl',
    after: 'an-embedded-stylesheet-missing-its-version.fixed.xsl',
  },
  {
    name: [
      'should declare 1.0 where only an element declaring 2.0 holds a newer',
      'construct, with --fix-suggestions',
    ].join(' '),
    flag: '--fix-suggestions',
    before: 'missing-version-over-a-nested-version.xsl',
    after: 'missing-version-over-a-nested-version.fixed.xsl',
  },
  {
    name: [
      'should declare 1.0 over an extension element, an extension function',
      'and a top-level element of another namespace, with --fix-suggestions',
    ].join(' '),
    flag: '--fix-suggestions',
    before: 'missing-version-over-an-extension.xsl',
    after: 'missing-version-over-an-extension.fixed.xsl',
  },
  {
    name: [
      'should declare 1.0 over white space in an element 1.0 keeps empty,',
      'with --fix-suggestions',
    ].join(' '),
    flag: '--fix-suggestions',
    before: 'missing-version-over-a-spaced-import.xsl',
    after: 'missing-version-over-a-spaced-import.fixed.xsl',
  },
  {
    name: 'should drop an orphan mode with --fix-suggestions',
    flag: '--fix-suggestions',
    before: 'mode-or-priority-without-match.xsl',
    after: 'mode-or-priority-without-match.fixed.xsl',
  },
  {
    name: [
      'should delete the select of a variable, param and with-param that',
      'also have a body with --fix-suggestions',
    ].join(' '),
    flag: '--fix-suggestions',
    before: 'variable-or-param-with-select-and-content.xsl',
    after: 'variable-or-param-with-select-and-content.fixed.xsl',
  },
  {
    name: [
      'should drop an orphan mode and priority written in the shadow',
      'spelling with --fix-suggestions',
    ].join(' '),
    flag: '--fix-suggestions',
    before: 'a-shadow-mode-the-fixer-drops.xsl',
    after: 'a-shadow-mode-the-fixer-drops.fixed.xsl',
  },
  {
    name: [
      'should delete a select written in the shadow spelling with',
      '--fix-suggestions',
    ].join(' '),
    flag: '--fix-suggestions',
    before: 'a-shadow-select-the-fixer-drops.xsl',
    after: 'a-shadow-select-the-fixer-drops.fixed.xsl',
  },
  {
    name: [
      'should delete a select however its delimiter and gaps are spelled',
      'with --fix-suggestions',
    ].join(' '),
    flag: '--fix-suggestions',
    before: 'variable-or-param-with-select-spelled-oddly.xsl',
    after: 'variable-or-param-with-select-spelled-oddly.fixed.xsl',
  },
  {
    name: [
      'should delete a single-quoted and a spaced',
      'disable-output-escaping with --fix-suggestions',
    ].join(' '),
    flag: '--fix-suggestions',
    before: 'using-disable-output-escaping-spelled-oddly.xsl',
    after: 'using-disable-output-escaping-spelled-oddly.fixed.xsl',
  },
  {
    name: [
      'should delete the shadow escaping a plain one stands beside',
      'with --fix-suggestions',
    ].join(' '),
    flag: '--fix-suggestions',
    before: 'using-disable-output-escaping-shadowed.xsl',
    after: 'using-disable-output-escaping-shadowed.fixed.xsl',
  },
  {
    name: 'should fix two expressions a line wrap crosses with --fix',
    flag: '--fix',
    before: 'a-fix-across-a-line-wrap.xsl',
    after: 'a-fix-across-a-line-wrap.fixed.xsl',
  },
  {
    name: 'should keep the byte order mark a file opens with under --fix',
    flag: '--fix',
    before: 'a-mark-the-fixer-keeps.xsl',
    after: 'a-mark-the-fixer-keeps.fixed.xsl',
  },
  {
    name: [
      'should count no column in the byte order mark under',
      '--fix-suggestions',
    ].join(' '),
    flag: '--fix-suggestions',
    before: 'a-mark-no-column-counts-in.xsl',
    after: 'a-mark-no-column-counts-in.fixed.xsl',
  },
]

/**
 * Cases where a flag leaves the `sheet` fixture untouched — a dry run, or a
 * plain `--fix` declining a suggestion.
 * @type {Array.<{name: string, flag: string, sheet: string}>}
 */
const UNCHANGED = [
  {
    name: 'cannot delete a redundant namespace declaration with plain --fix',
    flag: '--fix',
    sheet: 'redundant-namespace-declarations.xsl',
  },
  {
    name: 'cannot delete a namespace a literal result element carries out',
    flag: '--fix-suggestions',
    sheet: 'redundant-namespace-declarations-the-output-carries.xsl',
  },
  {
    name: 'cannot append to an exclusion list a shadow attribute hides',
    flag: '--fix-suggestions',
    sheet: 'leaking-result-namespace-a-shadowed-list.xsl',
  },
  {
    name: [
      'cannot exclude a namespace another prefix bound to it writes into a',
      'value',
    ].join(' '),
    flag: '--fix-suggestions',
    sheet: 'leaking-result-namespace-an-alias-written.xsl',
  },
  {
    name: [
      'cannot exclude a namespace whose prefix an xsl:if writes into a',
      'value',
    ].join(' '),
    flag: '--fix-suggestions',
    sheet: 'leaking-result-namespace-written-in-an-xsl-if.xsl',
  },
  {
    name: [
      'cannot exclude a namespace whose prefix a variable spells, read through',
      'another variable',
    ].join(' '),
    flag: '--fix-suggestions',
    sheet: 'leaking-result-namespace-written-in-a-chained-variable.xsl',
  },
  {
    name: 'cannot exclude a namespace whose prefix a string literal writes',
    flag: '--fix-suggestions',
    sheet: 'leaking-result-namespace-written-in-a-string.xsl',
  },
  {
    name: 'cannot trust #all to keep a namespace out of a 1.0 output',
    flag: '--fix-suggestions',
    sheet: 'redundant-namespace-declarations-all-in-xslt-1.xsl',
  },
  {
    name: [
      'cannot trust #all on a host to keep a namespace out of the output of',
      'the stylesheet it holds',
    ].join(' '),
    flag: '--fix-suggestions',
    sheet: 'redundant-namespace-declarations-a-host-excludes-all.xsl',
  },
  {
    name: 'cannot rewrite a literal a run behind an entity walks onto',
    flag: '--fix',
    sheet: 'an-entity-before-a-spaced-run.xsl',
  },
  {
    name: 'cannot declare a version whose prefix the root binds nowhere',
    flag: '--fix-suggestions',
    sheet: 'missing-version-declared-below-the-root.xsl',
  },
  {
    name: 'cannot declare 1.0 over an xsl:function',
    flag: '--fix-suggestions',
    sheet: 'missing-version-over-a-function.xsl',
  },
  {
    name: 'cannot declare 1.0 over an xsl:sequence',
    flag: '--fix-suggestions',
    sheet: 'missing-version-over-a-sequence.xsl',
  },
  {
    name: 'cannot declare 1.0 over an expression only 2.0 parses',
    flag: '--fix-suggestions',
    sheet: 'missing-version-over-a-conditional.xsl',
  },
  {
    name: 'cannot declare 1.0 over an empty value template',
    flag: '--fix-suggestions',
    sheet: 'missing-version-over-an-empty-value-template.xsl',
  },
  {
    name: 'cannot declare 1.0 over a name test in any namespace',
    flag: '--fix-suggestions',
    sheet: 'missing-version-over-a-namespace-wildcard.xsl',
  },
  {
    name: 'cannot declare 1.0 on a package root',
    flag: '--fix-suggestions',
    sheet: 'missing-version-in-a-package.xsl',
  },
  {
    name: 'cannot declare 1.0 over an xsl:iterate its xsl:fallback guards',
    flag: '--fix-suggestions',
    sheet: 'missing-version-over-a-fallback.xsl',
  },
  {
    name: 'cannot declare 1.0 over an xsl:document',
    flag: '--fix-suggestions',
    sheet: 'missing-version-over-a-document.xsl',
  },
  {
    name: 'cannot declare 1.0 over a call to upper-case',
    flag: '--fix-suggestions',
    sheet: 'missing-version-over-a-newer-function.xsl',
  },
  {
    name: 'cannot declare 1.0 over an xsl:expand-text on a literal element',
    flag: '--fix-suggestions',
    sheet: 'missing-version-over-a-text-template.xsl',
  },
  {
    name: 'cannot declare 1.0 over a use-when on a template',
    flag: '--fix-suggestions',
    sheet: 'missing-version-over-a-use-when.xsl',
  },
  {
    name: 'cannot declare 1.0 over a version an inner template declares',
    flag: '--fix-suggestions',
    sheet: 'missing-version-over-a-template-version.xsl',
  },
  {
    name: 'cannot declare 1.0 over an xsl:with-param in an xsl:apply-imports',
    flag: '--fix-suggestions',
    sheet: 'missing-version-over-an-imports-param.xsl',
  },
  {
    name: 'cannot declare 1.0 over character data in an xsl:value-of',
    flag: '--fix-suggestions',
    sheet: 'missing-version-over-a-value-of-body.xsl',
  },
  {
    name: 'cannot declare 1.0 over a mode of #current',
    flag: '--fix-suggestions',
    sheet: 'missing-version-over-a-current-mode.xsl',
  },
  {
    name: 'cannot declare 1.0 over excluding #all prefixes',
    flag: '--fix-suggestions',
    sheet: 'missing-version-over-every-prefix.xsl',
  },
  {
    name: 'cannot declare 1.0 over the xhtml output method',
    flag: '--fix-suggestions',
    sheet: 'missing-version-over-an-xhtml-method.xsl',
  },
  {
    name: 'cannot declare 1.0 over an omitted standalone',
    flag: '--fix-suggestions',
    sheet: 'missing-version-over-an-omitted-standalone.xsl',
  },
  {
    name: 'cannot declare 1.0 over an indent of true',
    flag: '--fix-suggestions',
    sheet: 'missing-version-over-a-boolean-indent.xsl',
  },
  {
    name: 'cannot declare 1.0 over a terminate written as a value template',
    flag: '--fix-suggestions',
    sheet: 'missing-version-over-a-terminate-template.xsl',
  },
  {
    name: 'cannot declare 1.0 over round with a precision',
    flag: '--fix-suggestions',
    sheet: 'missing-version-over-a-rounding-precision.xsl',
  },
  {
    name: 'cannot declare 1.0 over key with a document to search',
    flag: '--fix-suggestions',
    sheet: 'missing-version-over-a-key-in-a-document.xsl',
  },
  {
    name: 'cannot declare 1.0 over a call in the function namespace',
    flag: '--fix-suggestions',
    sheet: 'missing-version-over-a-library-call.xsl',
  },
  {
    name: 'cannot declare 1.0 over an xsl:value-of lacking its select',
    flag: '--fix-suggestions',
    sheet: 'missing-version-over-a-bare-value-of.xsl',
  },
  {
    name: 'cannot declare 1.0 over an empty xsl:next-match',
    flag: '--fix-suggestions',
    sheet: 'missing-version-over-a-next-match.xsl',
  },
  {
    name: 'cannot touch the file with --fix-dry-run',
    flag: '--fix-dry-run',
    sheet: 'redundant-whitespace.xsl',
  },
  {
    name: 'cannot drop the leading slashes with --fix-dry-run',
    flag: '--fix-dry-run',
    sheet: 'starts-with-double-slash.xsl',
  },
  {
    name: 'cannot delete a redundant import with --fix-dry-run',
    flag: '--fix-dry-run',
    sheet: 'redundant-import.xsl',
  },
  {
    name: 'cannot delete a redundant import with plain --fix',
    flag: '--fix',
    sheet: 'redundant-import.xsl',
  },
  {
    name: 'cannot delete an import holding a comment',
    flag: '--fix-suggestions',
    sheet: 'redundant-import-holding-a-comment.xsl',
  },
  {
    name: 'cannot delete a redundant include with plain --fix',
    flag: '--fix',
    sheet: 'repeated-include.xsl',
  },
  {
    name: 'cannot strip a boolean() wrapper with --fix-dry-run',
    flag: '--fix-dry-run',
    sheet: 'redundant-boolean-call.xsl',
  },
  {
    name: 'cannot shorten positional predicates with --fix-dry-run',
    flag: '--fix-dry-run',
    sheet: 'predicate-position-literal.xsl',
  },
  {
    name: 'cannot rewrite a count comparison with --fix-dry-run',
    flag: '--fix-dry-run',
    sheet: 'count-compared-to-zero.xsl',
  },
  {
    name: 'cannot rewrite a 1.0 count comparison with --fix-dry-run',
    flag: '--fix-dry-run',
    sheet: 'count-in-xslt-1-0.xsl',
  },
  {
    name: 'cannot abbreviate a predicated step in a 1.0 stylesheet with --fix',
    flag: '--fix',
    sheet: 'unabbreviated-axis-in-xslt-1.xsl',
  },
  {
    name: 'cannot drop a child axis whose test would take another with --fix',
    flag: '--fix',
    sheet: 'unabbreviated-axis-before-a-test-of-another-axis.xsl',
  },
  {
    name: 'cannot rewrite an entity-encoded comparison with --fix-dry-run',
    flag: '--fix-dry-run',
    sheet: 'count-entity-comparison.xsl',
  },
  {
    name: 'cannot rewrite a double negation with --fix-dry-run',
    flag: '--fix-dry-run',
    sheet: 'redundant-double-negation.xsl',
  },
  {
    name: 'cannot rewrite a string-length comparison with --fix-dry-run',
    flag: '--fix-dry-run',
    sheet: 'string-length-compared-to-zero.xsl',
  },
  {
    name: 'cannot rewrite a string-length comparison with plain --fix',
    flag: '--fix',
    sheet: 'string-length-compared-to-zero.xsl',
  },
  {
    name: 'cannot rewrite a name comparison with plain --fix',
    flag: '--fix',
    sheet: 'name-compared-to-string.xsl',
  },
  {
    name: 'cannot rewrite a translate case fold with plain --fix',
    flag: '--fix',
    sheet: 'translate-for-case.xsl',
  },
  {
    name: 'cannot exclude a leaking prefix with plain --fix',
    flag: '--fix',
    sheet: 'leaking-result-namespace.xsl',
  },
  {
    name: 'cannot rewrite a boolean-constant test with plain --fix',
    flag: '--fix',
    sheet: 'incorrect-use-of-boolean-constants.xsl',
  },
  {
    name: 'cannot anchor a leading // select under any flag',
    flag: '--fix-suggestions',
    sheet: 'scans-whole-document.xsl',
  },
  {
    name: 'cannot prepend $ to a bare variable name with plain --fix',
    flag: '--fix',
    sheet: 'confusing-variable-and-node.xsl',
  },
  {
    name: 'cannot wrap loose text in xsl:text with plain --fix',
    flag: '--fix',
    sheet: 'text-outside-xsl-text.xsl',
  },
  {
    name: 'cannot wrap loose text where no prefix binds the XSLT namespace',
    flag: '--fix-suggestions',
    sheet: 'text-outside-xsl-text-under-no-prefix.xsl',
  },
  {
    name: 'cannot apply a suggestion with plain --fix',
    flag: '--fix',
    sheet: 'using-disable-output-escaping.xsl',
  },
  {
    name: 'cannot delete a select beside a body with plain --fix',
    flag: '--fix',
    sheet: 'variable-or-param-with-select-and-content.xsl',
  },
  {
    name: [
      'cannot choose between a select written in both spellings with',
      '--fix-suggestions',
    ].join(' '),
    flag: '--fix-suggestions',
    sheet: 'a-select-written-in-both-spellings.xsl',
  },
  {
    name: [
      'cannot delete a declaration exclude-result-prefixes names with',
      '--fix',
    ].join(' '),
    flag: '--fix',
    sheet: 'an-excluded-result-prefix.xsl',
  },
  {
    name: 'cannot collapse a wrap standing behind a trailing space',
    flag: '--fix',
    sheet: 'a-wrap-behind-a-trailing-space.xsl',
  },
  {
    name: 'cannot strip an escaping attribute off a literal result element',
    flag: '--fix-suggestions',
    sheet: 'disable-output-escaping-on-a-literal-result-element.xsl',
  },
  {
    name: 'cannot strip an escaping attribute off text that spells markup',
    flag: '--fix-suggestions',
    sheet: 'an-escaping-that-carries-markup.xsl',
  },
]

/**
 * Cases where a flag fixes a defect, so its check name leaves the report.
 * @type {Array.<{name: string, flag: string, sheet: string, check: string}>}
 */
const DROPPED = [
  {
    name: 'should drop the fixed defect from the report',
    flag: '--fix',
    sheet: 'redundant-whitespace.xsl',
    check: 'redundant-whitespace',
  },
  {
    name: 'should drop the abbreviated axis from the report',
    flag: '--fix',
    sheet: 'unabbreviated-axis.xsl',
    check: 'unabbreviated-axis',
  },
  {
    name: [
      'should drop the fixed starts-with-double-slash defect from the',
      'report',
    ].join(' '),
    flag: '--fix-suggestions',
    sheet: 'starts-with-double-slash.xsl',
    check: 'starts-with-double-slash',
  },
  {
    name: 'should drop the fixed redundant-import defect from the report',
    flag: '--fix-suggestions',
    sheet: 'redundant-import.xsl',
    check: 'redundant-import',
  },
  {
    name: 'should drop the fixed boolean-call defect from the report',
    flag: '--fix',
    sheet: 'redundant-boolean-call.xsl',
    check: 'redundant-boolean-call',
  },
  {
    name: 'should drop the fixed predicate-position defect from the report',
    flag: '--fix',
    sheet: 'predicate-position-literal.xsl',
    check: 'predicate-position-literal',
  },
  {
    name: 'should drop the fixed count defect from the report',
    flag: '--fix',
    sheet: 'count-compared-to-zero.xsl',
    check: 'count-compared-to-zero',
  },
  {
    name: 'should drop a fixed 1.0 count defect from the report',
    flag: '--fix',
    sheet: 'count-in-xslt-1-0.xsl',
    check: 'count-compared-to-zero',
  },
  {
    name: 'should drop a fixed entity-encoded count defect from the report',
    flag: '--fix',
    sheet: 'count-entity-comparison.xsl',
    check: 'count-compared-to-zero',
  },
  {
    name: 'should drop a fixed entity-shifted count defect from the report',
    flag: '--fix',
    sheet: 'count-shifted-comparison.xsl',
    check: 'count-compared-to-zero',
  },
  {
    name: 'should drop the fixed double-negation defect from the report',
    flag: '--fix',
    sheet: 'redundant-double-negation.xsl',
    check: 'redundant-double-negation',
  },
  {
    name: 'should drop the fixed string-length defect with --fix-suggestions',
    flag: '--fix-suggestions',
    sheet: 'string-length-compared-to-zero.xsl',
    check: 'string-length-compared-to-zero',
  },
  {
    name: 'should drop the fixed name defect with --fix-suggestions',
    flag: '--fix-suggestions',
    sheet: 'name-compared-to-string.xsl',
    check: 'name-compared-to-string',
  },
  {
    name: 'should drop the fixed translate defect with --fix-suggestions',
    flag: '--fix-suggestions',
    sheet: 'translate-for-case.xsl',
    check: 'translate-for-case',
  },
  {
    name: [
      'should drop the fixed leaking-result-namespace defect with',
      '--fix-suggestions',
    ].join(' '),
    flag: '--fix-suggestions',
    sheet: 'leaking-result-namespace.xsl',
    check: 'leaking-result-namespace',
  },
  {
    name: 'should drop the fixed boolean-constant defect with --fix-suggestions',
    flag: '--fix-suggestions',
    sheet: 'incorrect-use-of-boolean-constants.xsl',
    check: 'incorrect-use-of-boolean-constants',
  },
  {
    name: [
      'should drop the fixed confusing-variable-and-node defect with',
      '--fix-suggestions',
    ].join(' '),
    flag: '--fix-suggestions',
    sheet: 'confusing-variable-and-node.xsl',
    check: 'confusing-variable-and-node',
  },
  {
    name: [
      'should drop the fixed text-outside-xsl-text defect with',
      '--fix-suggestions',
    ].join(' '),
    flag: '--fix-suggestions',
    sheet: 'text-outside-xsl-text.xsl',
    check: 'text-outside-xsl-text',
  },
  {
    name: 'should drop a count comparison whose expression crosses a wrap',
    flag: '--fix',
    sheet: 'a-fix-across-a-line-wrap.xsl',
    check: 'count-compared-to-zero',
  },
  {
    name: 'should drop an axis whose step crosses a wrap',
    flag: '--fix',
    sheet: 'a-fix-across-a-line-wrap.xsl',
    check: 'unabbreviated-axis',
  },
  {
    name: 'cannot report the whitespace a wider fix removed with --fix',
    flag: '--fix',
    sheet: 'overlapping-fixes.xsl',
    check: 'redundant-whitespace',
  },
  {
    name: 'cannot report the whitespace a wider fix would remove with --fix-dry-run',
    flag: '--fix-dry-run',
    sheet: 'overlapping-fixes.xsl',
    check: 'redundant-whitespace',
  },
  {
    name: 'cannot report the whitespace a wider fix removed beside a directive',
    flag: '--fix',
    sheet: 'a-directive-beside-a-fix.xsl',
    check: 'redundant-whitespace',
  },
  {
    name: 'cannot report a nested double negation one --fix run unwrapped',
    flag: '--fix',
    sheet: 'nested-double-negation.xsl',
    check: 'redundant-double-negation',
  },
]

/**
 * Cases where the stylesheet a fixing run leaves draws exactly the errors a
 * row names on the run after it. A version the fix declares holds every
 * construct the stylesheet uses, and where 1.0 cannot, the fix declines and
 * the missing version stays the one error (#1175, #1315).
 * @type {Array.<{name: string, flag: string, sheet: string,
 *  errors: Array.<string>}>}
 */
const SETTLED = [
  {
    name: 'cannot leave a declared version refusing a plain stylesheet',
    flag: '--fix-suggestions',
    sheet: 'missing-version-in-stylesheet.xsl',
    errors: [],
  },
  {
    name: 'cannot leave a declared version refusing an xsl:function',
    flag: '--fix-suggestions',
    sheet: 'missing-version-over-a-function.xsl',
    errors: ['missing-version-in-stylesheet'],
  },
  {
    name: 'cannot leave a declared version refusing an xsl:sequence',
    flag: '--fix-suggestions',
    sheet: 'missing-version-over-a-sequence.xsl',
    errors: ['missing-version-in-stylesheet'],
  },
  {
    name: 'cannot leave a declared version refusing an expression',
    flag: '--fix-suggestions',
    sheet: 'missing-version-over-a-conditional.xsl',
    errors: ['missing-version-in-stylesheet'],
  },
  {
    name: 'cannot leave a declared version refusing what an inner 2.0 holds',
    flag: '--fix-suggestions',
    sheet: 'missing-version-over-a-nested-version.xsl',
    errors: [],
  },
  {
    name: 'cannot leave a declared version refusing an extension',
    flag: '--fix-suggestions',
    sheet: 'missing-version-over-an-extension.xsl',
    errors: [],
  },
  {
    name: 'cannot leave a declared version refusing a parameter it imports',
    flag: '--fix-suggestions',
    sheet: 'missing-version-over-an-imports-param.xsl',
    errors: ['missing-version-in-stylesheet'],
  },
]

/**
 * Every row of the four tables above, in one list, so no two of them can be
 * seeded under the same name.
 * @type {Array.<{name: string, flag: string}>}
 */
const ROWS = [...APPLIED, ...UNCHANGED, ...DROPPED, ...SETTLED]

/**
 * The arguments a row's run takes: its flag, and the configuration it names
 * beside it, read from the fixtures, where it names one.
 * @param {{flag: string, config: (string|undefined)}} row - A row
 * @return {string} - The arguments as JSON, which keys the yard of the run
 */
const argued = function(row) {
  return JSON.stringify([row.flag].concat(
    [row.config].filter(Boolean).flatMap(
      (config) => ['--config', path.resolve(__dirname, 'resources', 'fix', config)],
    ),
  ))
}

/**
 * A directory per flag and configuration, holding every stylesheet the run
 * they make is asked about, keyed by the arguments of that run.
 * @type {Map.<string, string>}
 */
const YARDS = new Map()

/**
 * The scratch file each row is seeded into, keyed by the row. One directory per
 * run means one process per flag rather than one per row, and 79 rows spending
 * a node startup each is where 15 of the suite's 16 seconds went (#689). The
 * rows of a run do share a corpus this way, so a cross-file check reads all of
 * them at once, which the first test below is what keeps honest.
 * @type {Map.<object, string>}
 */
const SEEDED = new Map(ROWS.map((row, index) => {
  const key = argued(row)
  if (!YARDS.has(key)) {
    YARDS.set(key, fs.mkdtempSync(path.join(os.tmpdir(), 'xslint-fix-')))
  }
  const file = path.join(YARDS.get(key), `sheet-${index}.xsl`)
  fs.writeFileSync(file, ended(row, row.before ?? row.sheet))
  return [row, file]
}))

/**
 * What each run printed on stdout and stderr, from the single one that fixed
 * everything it held, keyed by its arguments.
 * @type {Map.<string, {stdout: string, stderr: string}>}
 */
const REPORTED = new Map(
  [...YARDS].map(
    ([key, yard]) => [
      key, xslintStreams(JSON.parse(key).concat(['--preset', 'all', yard])),
    ],
  ),
)

/**
 * The lines of a report that speak about one file. A batched run reports on
 * every stylesheet it was given, so a row asking whether its own defect is gone
 * must not read a neighbour's — which also makes the question stricter than the
 * whole-report search it replaces.
 * @param {string} report - What the run printed
 * @param {string} file - The stylesheet in question
 * @return {string} - Only the lines naming that file
 */
const about = function(report, file) {
  return report.split('\n').filter((line) => line.includes(file)).join('\n')
}

/**
 * The cross-file checks — the only ones a shared yard could confuse. A yard is
 * one corpus, so a neighbour's text can stand in as the usage that saves a
 * declaration, which hides a defect and never invents one. A row pinning file
 * content turns red if a fix goes missing, so a row asserting an absence may
 * name no check that reads across files.
 * @type {Array.<string>}
 */
const CROSS = fs
  .readdirSync(path.join(__dirname, '..', 'src', 'resources', 'checks', 'corpus'))
  .map((file) => path.basename(file, '.yaml'))

/**
 * Stylesheets saved in an encoding they declare, each beside the sheet the
 * one run fixing them all must leave. EUC-JP reads the UTF-8 `é` as a
 * character no one byte spells, and a fix writes the character a reference
 * stands for, which ISO-8859-1 has no byte for past U+00FF, so both of those
 * sheets stay as they were (#1445).
 * @type {Array.<{name: string, label: string, before: string, after: string,
 *  spelled: function(string): Buffer}>}
 */
const ENCODED = [
  {
    name: 'should write a fix to an ISO-8859-1 stylesheet back in ISO-8859-1',
    label: 'ISO-8859-1',
    before: 'encoding/cafe.xsl',
    after: 'encoding/cafe.fixed.xsl',
    spelled: (text) => Buffer.from(text, 'latin1'),
  },
  {
    name: 'should write a fix to a UTF-16 stylesheet back in UTF-16',
    label: 'UTF-16',
    before: 'encoding/cafe.xsl',
    after: 'encoding/cafe.fixed.xsl',
    spelled: (text) => Buffer.from(`\ufeff${text}`, 'utf16le').swap16(),
  },
  {
    name: 'cannot write a fix into an EUC-JP stylesheet that cannot hold it',
    label: 'EUC-JP',
    before: 'encoding/cafe.xsl',
    after: 'encoding/cafe.xsl',
    spelled: (text) => Buffer.from(text),
  },
  {
    name: [
      'cannot write a fix into an ISO-8859-1 stylesheet',
      'as a character past U+00FF',
    ].join(' '),
    label: 'ISO-8859-1',
    before: 'fix/a-reference-outside-latin-1.xsl',
    after: 'fix/a-reference-outside-latin-1.xsl',
    spelled: (text) => Buffer.from(text, 'latin1'),
  },
]

/**
 * A committed fixture as a row spells it, its declaration naming the
 * encoding of the row.
 * @param {{label: string, spelled: function(string): Buffer}} row - A row
 * @param {string} name - Fixture path under `test/resources`
 * @return {Buffer} - The bytes of the fixture in that encoding
 */
const transcoded = function(row, name) {
  return row.spelled(
    fs.readFileSync(path.resolve(__dirname, 'resources', name), 'utf-8')
      .replace('UTF-8', row.label),
  )
}

/**
 * The directory the encoding rows are seeded into, which one run fixes.
 * @type {string}
 */
const ENCODINGS = fs.mkdtempSync(path.join(os.tmpdir(), 'xslint-encoding-'))

/**
 * The scratch file each encoding row is seeded into, keyed by the row.
 * @type {Map.<object, string>}
 */
const TRANSCODED = new Map(ENCODED.map((row, index) => {
  const file = path.join(ENCODINGS, `sheet-${index}.xsl`)
  fs.writeFileSync(file, transcoded(row, row.before))
  return [row, file]
}))

runXslint(['--fix', '--preset', 'all', ENCODINGS])

describe('fixer', function() {
  it('cannot let a dropped row name a cross-file check', function() {
    assert.deepEqual(
      DROPPED.filter((row) => CROSS.includes(row.check)).map((row) => row.name),
      [],
      [
        'a row asks whether a cross-file check is gone from a stylesheet that',
        'shares its corpus with 78 others, so a neighbour supplying the',
        'usage would answer yes as loudly as the fix does',
      ].join(' '),
    )
  })
  APPLIED.forEach((row) => {
    it(row.name, function() {
      assert.equal(
        fs.readFileSync(SEEDED.get(row), 'utf-8'), ended(row, row.after),
      )
    })
  })
  UNCHANGED.forEach((row) => {
    it(row.name, function() {
      assert.equal(
        fs.readFileSync(SEEDED.get(row), 'utf-8'), fixture(row.sheet),
      )
    })
  })
  DROPPED.forEach((row) => {
    it(row.name, function() {
      assert.ok(
        !about(REPORTED.get(argued(row)).stdout, SEEDED.get(row))
          .includes(row.check),
      )
    })
  })
  SETTLED.forEach((row) => {
    it(row.name, function() {
      assert.deepEqual(
        lint([{
          file: SEEDED.get(row),
          content: fs.readFileSync(SEEDED.get(row), 'utf-8'),
        }], {preset: 'all'})
          .filter((defect) => defect.severity === 'error')
          .map((defect) => defect.name),
        row.errors,
      )
    })
  })
  it('cannot abbreviate a parent axis that has no short form', function() {
    const file = scratch(fixture('unabbreviated-axis.xsl'))
    runXslint(['--fix', '--preset', 'all', file])
    assert.ok(fs.readFileSync(file, 'utf-8').includes('parent::n'))
  })
  it('should abbreviate an axis in a wrapped value of a CRLF file', function() {
    const file = scratch(
      fixture('unabbreviated-axis-in-a-wrapped-value.xsl')
        .replace(/\n/g, '\r\n'),
    )
    runXslint(['--fix', '--preset', 'all', file])
    assert.equal(
      fs.readFileSync(file, 'utf-8'),
      fixture('unabbreviated-axis-in-a-wrapped-value.fixed.xsl')
        .replace(/\n/g, '\r\n'),
    )
  })
  it('should delete a duplicate import from a CRLF file', function() {
    const file = scratch(
      fixture('redundant-import-spelled-every-way.xsl')
        .replace(/\n/g, '\r\n'),
    )
    runXslint(['--fix-suggestions', '--preset', 'all', file])
    assert.equal(
      fs.readFileSync(file, 'utf-8'),
      fixture('redundant-import-spelled-every-way.fixed.xsl')
        .replace(/\n/g, '\r\n'),
    )
  })
  it('should announce how many defects --fix would fix', function() {
    const file = scratch(fixture('redundant-whitespace.xsl'))
    assert.ok(
      xslintStreams(['--preset', 'all', file]).stderr
        .includes('fixable with --fix'),
    )
  })
  it('should announce a suggestion under --fix-suggestions', function() {
    const file = scratch(fixture('using-disable-output-escaping.xsl'))
    assert.ok(
      xslintStreams(['--preset', 'all', file]).stderr
        .includes('fixable with --fix-suggestions'),
    )
  })
  it('cannot warn of an overlap a later pass fixes', function() {
    const file = scratch(fixture('overlapping-fixes.xsl'))
    assert.ok(
      !xslintStreams(['--fix', '--preset', 'all', file]).stderr
        .includes('overlaps another fix'),
    )
  })
  it('cannot repeat a warning of the lint on every pass', function() {
    assert.equal(
      REPORTED.get(argued({flag: '--fix'})).stderr
        .split('\n')
        .filter((line) => line.includes('no-rule-but-in-this-fixture'))
        .length,
      1,
    )
  })
  it(
    'should preserve wrapped text values including ]]> and CR on re-parse',
    function() {
      const row = APPLIED.find(
        (one) => one.before.startsWith('text-outside-xsl-text.'),
      )
      const doc = xml.parsedFromString(
        fs.readFileSync(SEEDED.get(row), 'utf-8'),
      )
      assert.deepEqual(
        Array.from(doc.getElementsByTagName('xsl:if'))
          .map((node) => node.textContent),
        ['hello', '&', '<', 'a & b < c', 'a ]]> b', 'a \r b']
          .map((text) => `\n      ${text}\n    `),
      )
    },
  )
  ENCODED.forEach((row) => {
    it(row.name, function() {
      assert.deepEqual(
        fs.readFileSync(TRANSCODED.get(row)), transcoded(row, row.after),
        `cannot leave the ${row.label} stylesheet as it should`,
      )
    })
  })
  REWRITTEN.forEach((name) => {
    it(`cannot leave ${name} malformed`, function() {
      assert.doesNotThrow(() => xml.parsedFromString(fixture(name)))
    })
  })
})
