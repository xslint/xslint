/*
 * SPDX-FileCopyrightText: Copyright (c) 2025-2026 Max Trunnikov
 * SPDX-License-Identifier: MIT
 */

const {reporterOf} = require('../src/reporters')
const {kinds} = require('../src/resources/checks.json')
const assert = require('assert')
const path = require('path')
const fs = require('fs')

/**
 * Where the defects the pinned reports are drawn from stand, beside the report
 * each format writes of them.
 * @type {string}
 */
const PINS = path.resolve(__dirname, 'resources', 'reporters')

/**
 * Each format whose whole report is pinned, beside the file that holds it.
 * @type {Array.<{format: string, report: string}>}
 */
const PINNED = [
  {format: 'gitlab', report: 'gitlab.json'},
  {format: 'checkstyle', report: 'checkstyle.xml'},
]

/**
 * Run a reporter over given defects and capture what it writes to stdout.
 * @param {function(Array.<object>): void} report - Reporter under test
 * @param {Array.<object>} defects - Defects to report
 * @return {string} - The captured output
 */
const capture = function(report, defects) {
  const lines = []
  const original = console.log
  console.log = (line) => lines.push(line)
  try {
    report(defects)
  } finally {
    console.log = original
  }
  return lines.join('\n')
}

/**
 * A defect of given severity, its file under the working directory so the
 * relative path is deterministic.
 * @param {string} severity - Defect severity
 * @return {object} - Defect
 */
const defect = function(severity) {
  return {
    name: 'short-names',
    severity: severity,
    message: 'Use a descriptive name',
    file: path.join(process.cwd(), 'sheets', 'a.xsl'),
    line: 16,
    pos: 3,
  }
}

/**
 * A defect carrying the given fix, so a report is asked about the fix alone.
 * @param {object} fix - The fix it carries
 * @return {object} - Defect
 */
const fixed = function(fix) {
  return {...defect('warning'), fix: fix}
}

/**
 * The defects every pinned report is drawn from, each file resolved under the
 * working directory, as a run names the files it reads.
 * @return {Array.<object>} - Defects
 */
const drawn = function() {
  return JSON.parse(fs.readFileSync(path.join(PINS, 'defects.json'), 'utf-8'))
    .map((found) => ({...found, file: path.resolve(found.file)}))
}

/**
 * A pinned report as a run writes it. An XML file in this tree opens with the
 * license comment, which no run writes, so it is dropped.
 * @param {string} report - Name of the file holding the report
 * @return {string} - The report
 */
const pinned = function(report) {
  return fs.readFileSync(path.join(PINS, report), 'utf-8')
    .replace(/<!--.*?-->\n/s, '')
}

describe('reporters', function() {
  PINNED.forEach((row) => {
    it(`writes the ${row.format} report the committed one holds`, function() {
      assert.equal(
        `${capture(reporterOf(row.format), drawn())}\n`,
        pinned(row.report),
        `wrote a ${row.format} report other than the one committed`,
      )
    })
  })
  it('gives two defects of one check on one line two fingerprints', function() {
    const issues = JSON.parse(capture(
      reporterOf('gitlab'), [defect('warning'), {...defect('warning'), pos: 27}],
    ))
    assert.notEqual(
      issues[0].fingerprint,
      issues[1].fingerprint,
      'gave two defects of one check on one line the same fingerprint',
    )
  })
  it('keeps the fingerprint of a defect that only moved down', function() {
    assert.equal(
      JSON.parse(capture(reporterOf('gitlab'), [defect('warning')]))[0]
        .fingerprint,
      JSON.parse(capture(
        reporterOf('gitlab'), [{...defect('warning'), line: 41}],
      ))[0].fingerprint,
      'changed the fingerprint of a defect a line above it pushed down',
    )
  })
  it('reports a defect as a JSON object with position and message', function() {
    assert.deepStrictEqual(
      JSON.parse(capture(reporterOf('json'), [defect('warning')]))[0],
      {
        rule: 'short-names',
        severity: 'warning',
        message: 'Use a descriptive name',
        file: 'sheets/a.xsl',
        line: 16,
        column: 3,
      },
    )
  })
  it('carries the span and the replacement of a fix into the JSON report',
    function() {
      assert.deepStrictEqual(
        JSON.parse(capture(reporterOf('json'), [fixed(
          {line: 16, col: 12, value: 'count(a) = 0', replacement: 'not(a)'},
        )]))[0].fix,
        {
          line: 16,
          column: 12,
          value: 'count(a) = 0',
          replacement: 'not(a)',
          suggestion: false,
        },
      )
    })
  it('grades a suggested fix as one in the JSON report', function() {
    assert.equal(
      JSON.parse(capture(reporterOf('json'), [fixed({
        line: 16, col: 12, value: '//a', replacement: 'a', suggestion: true,
      })]))[0].fix.suggestion,
      true,
    )
  })
  it('carries no fix at all on a defect that has none', function() {
    assert.ok(
      !Object.hasOwn(
        JSON.parse(capture(reporterOf('json'), [defect('warning')]))[0], 'fix',
      ),
      'a defect nothing can fix carries a fix in the JSON report',
    )
  })
  it('reports an empty JSON array when there are no defects', function() {
    assert.deepStrictEqual(JSON.parse(capture(reporterOf('json'), [])), [])
  })
  it('names an out-of-tree file by its absolute path, not a climb', function() {
    const outside = path.join(path.parse(process.cwd()).root, 'out', 'a.xsl')
    const reported = JSON.parse(capture(
      reporterOf('json'), [{...defect('warning'), file: outside}],
    ))
    assert.equal(reported[0].file, outside.split(path.sep).join('/'))
  })
  it('names a file under a dot-dot directory by its relative path', function() {
    const reported = JSON.parse(capture(
      reporterOf('json'),
      [{...defect('warning'), file: path.join(process.cwd(), '..cache', 'a.xsl')}],
    ))
    assert.equal(reported[0].file, '..cache/a.xsl')
  })
  it('reports the SARIF version', function() {
    assert.equal(
      JSON.parse(capture(reporterOf('sarif'), [defect('warning')])).version,
      '2.1.0',
    )
  })
  it('places a SARIF result at the defect location', function() {
    const log = JSON.parse(capture(reporterOf('sarif'), [defect('warning')]))
    assert.deepStrictEqual(
      log.runs[0].results[0].locations[0].physicalLocation.region,
      {startLine: 16, startColumn: 3},
    )
  })
  it('encodes a hash and a percent in a SARIF file URI', function() {
    const log = JSON.parse(capture(reporterOf('sarif'), [{
      ...defect('warning'),
      file: path.join(process.cwd(), 'xsl', 'lists#2 100%.xsl'),
    }]))
    assert.strictEqual(
      log.runs[0].results[0].locations[0].physicalLocation.artifactLocation.uri,
      'xsl/lists%232%20100%25.xsl',
      'left a raw hash, space or percent in the SARIF file URI',
    )
  })
  it('names an out-of-tree SARIF file by a file URI', function() {
    const log = JSON.parse(capture(reporterOf('sarif'), [{
      ...defect('warning'),
      file: path.resolve(path.sep, 'outside dir', 'a#b.xsl'),
    }]))
    assert.ok(
      /^file:\/\/\/.*outside%20dir\/a%23b\.xsl$/.test(
        log.runs[0].results[0].locations[0].physicalLocation
          .artifactLocation.uri,
      ),
      'did not name an out-of-tree SARIF file by an encoded file URI',
    )
  })
  it('derives a SARIF rule from the defect', function() {
    const log = JSON.parse(capture(reporterOf('sarif'), [defect('warning')]))
    assert.equal(log.runs[0].tool.driver.rules[0].id, 'short-names')
  })
  it('describes a SARIF rule by its check, whatever its first defect says',
    function() {
      const log = JSON.parse(capture(reporterOf('sarif'), [defect('warning')]))
      assert.equal(
        log.runs[0].tool.driver.rules[0].shortDescription.text,
        kinds.xpath['short-names'].message,
        'took the SARIF rule description from a defect, not from its check',
      )
    })
  it('describes a SARIF rule by the summary of a check worded two ways',
    function() {
      const log = JSON.parse(capture(reporterOf('sarif'), [{
        ...defect('error'),
        name: 'malformed-stylesheet',
        message: kinds.validation['malformed-stylesheet'].namespace,
      }]))
      assert.equal(
        log.runs[0].tool.driver.rules[0].shortDescription.text,
        kinds.validation['malformed-stylesheet'].summary,
        'described a check worded two ways by only one of its faults',
      )
    })
  it('grades a SARIF rule at the severity its check declares', function() {
    const log = JSON.parse(capture(reporterOf('sarif'), [defect('error')]))
    assert.equal(
      log.runs[0].tool.driver.rules[0].defaultConfiguration.level,
      'warning',
      'took the SARIF rule level from a defect, not from its check',
    )
  })
  it('grades a SARIF rule at the severity the run gives its check', function() {
    const log = JSON.parse(capture(
      (found) => reporterOf('sarif')(found, {'short-names': 'error'}),
      [defect('warning')],
    ))
    assert.equal(
      log.runs[0].tool.driver.rules[0].defaultConfiguration.level,
      'error',
      'ignored the severity the configuration gives the check',
    )
  })
  it('maps an error defect to the SARIF error level', function() {
    const log = JSON.parse(capture(reporterOf('sarif'), [defect('error')]))
    assert.equal(log.runs[0].results[0].level, 'error')
  })
  it('emits a GitHub warning command at the defect location', function() {
    assert.ok(
      capture(reporterOf('github'), [defect('warning')])
        .includes('::warning file=sheets/a.xsl,line=16,col=3'),
    )
  })
  it('maps an error defect to a GitHub error command', function() {
    assert.ok(
      capture(reporterOf('github'), [defect('error')]).startsWith('::error '),
    )
  })
  it('carries the rule name as the GitHub annotation title', function() {
    assert.ok(
      capture(reporterOf('github'), [defect('warning')])
        .includes('title=short-names'),
    )
  })
})
