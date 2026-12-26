/*
 * SPDX-FileCopyrightText: Copyright (c) 2025-2026 Max Trunnikov
 * SPDX-License-Identifier: MIT
 */

const {
  runXslint, spawnXslint, xslintStatus, xslintStreams, xslintUnread,
  repository,
} = require('./helpers')
const {PRESETS, SUFFIXES, excluded, pruned} = require('../src/xslint')
const assert = require('assert')
const version = require('../src/version')
const path = require('path')
const fs = require('fs')
const os = require('os')
const {kinds} = require('../src/resources/checks.json')

/**
 * A scratch directory holding the sheet a baseline is recorded from as `a.xsl`
 * in each of the subdirectories named, `.` for its root, with the baseline a
 * run over the whole of it writes beside them.
 * @param {Array.<string>} subs - Where the copies of the sheet go
 * @return {{dir: string, file: string}} - The directory and its baseline
 */
const baselined = function(subs) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xslint-'))
  for (const sub of subs) {
    fs.mkdirSync(path.join(dir, sub), {recursive: true})
    fs.copyFileSync(
      'test/resources/baseline/recorded.xsl', path.join(dir, sub, 'a.xsl'),
    )
  }
  const file = path.join(dir, 'baseline.json')
  xslintStatus(['--preset', 'all', '--baseline-write', file, dir])
  return {dir: dir, file: file}
}

/**
 * The two runs that rewrite a baseline file, each by the flags it is given
 * the file through.
 * @type {Array.<{name: string, flags: function(string): Array.<string>}>}
 */
const REWRITES = [
  {name: 'prune', flags: (file) => ['--baseline', file, '--baseline-prune']},
  {name: 'rewrite', flags: (file) => ['--baseline-write', file]},
]

/**
 * The two sizes of report a piped run is asked for. Twenty copies of the
 * fixture sheet stand past what a pipe takes, so the run is left writing into
 * a full one, which is #767's shape; two fit wherever they are read, so the
 * run is over before the reader looks and node's own flush throws the report
 * away (#822). How wide a pipe the host gives decides which a run meets.
 * @type {Array.<{name: string, piped: number}>}
 */
const PIPES = [
  {
    name: 'should write a report wider than the pipe nobody reads',
    piped: 20,
  },
  {
    name: 'should write a report narrower than the pipe nobody reads',
    piped: 2,
  },
]

/**
 * The formats a CI outside GitHub reads, each beside whether its report holds a
 * defect of the check the sheet with some violations draws.
 * @type {Array.<{format: string, drawn: function(string): boolean}>}
 */
const FORGES = [
  {
    format: 'gitlab',
    drawn: (report) => JSON.parse(report)
      .some((issue) => issue.check_name === 'short-names'),
  },
  {
    format: 'checkstyle',
    drawn: (report) => report.includes('source="xslint.short-names"'),
  },
]

/**
 * The check a defect line ends with, in the parentheses the text reporter puts
 * it in.
 * @type {RegExp}
 */
const NAMED = /\(([a-z0-9-]+)\)\r?$/

/**
 * The names a stylesheet is read under, spelled here rather than taken from
 * the code: a table derived from `SUFFIXES` loses a row when the list loses a
 * suffix, so the one mutation these rows exist to catch left them green by
 * taking one of them away. The gate below holds the two together.
 * @type {Array.<string>}
 */
const SPELLINGS = ['.xsl', '.xslt']

/**
 * The stylesheet both spellings of a name are given, and the checks it draws.
 * A suffix discovery does not know reads as a clean file rather than as one
 * nothing looked at, so these same bytes drew four defects under one name and
 * none at all under the other (#924).
 * @type {{file: string, drawn: Array.<string>}}
 */
const SPELLED = {
  file: 'test/resources/stylesheets/xsl-with-some-violations.xsl',
  drawn: [
    'setting-value-of-variable-incorrectly',
    'short-names',
    'starts-with-double-slash',
    'unused-named-template',
  ],
}

/**
 * The checks a report names, one per defect it printed, in the order it
 * printed them.
 * @param {string} printed - What a run printed
 * @return {Array.<string>} - The check names
 */
const drawn = function(printed) {
  return printed.split('\n')
    .map((line) => NAMED.exec(line))
    .filter((found) => found !== null)
    .map((found) => found[1])
}

/**
 * What a pattern covers, and so what the walk may leave unopened. One reaching
 * every file under a directory is safe to skip; one naming the directory alone
 * excludes a path no walk hands back, and a negated one excludes what stands
 * anywhere else, so skipping on either drops the stylesheets under it from a
 * report that keeps them (#923).
 * @type {Array.<{pattern: string, dir: string, prunes: boolean}>}
 */
const PRUNING = [
  {pattern: 'shut/**', dir: 'shut', prunes: true},
  {pattern: '**/shut/**', dir: 'shut', prunes: true},
  {pattern: '**/shut/**', dir: 'over/shut', prunes: true},
  {pattern: '**/shut/**', dir: '.hidden/shut', prunes: true},
  {pattern: '{shut,barred}/**', dir: 'barred', prunes: true},
  {pattern: 'shut/**', dir: 'open', prunes: false},
  {pattern: '**/shut', dir: 'shut', prunes: false},
  {pattern: 'shut', dir: 'shut', prunes: false},
  {pattern: 'shut/**/*.xsl', dir: 'shut', prunes: false},
  {pattern: '!shut/**', dir: 'shut/deeper', prunes: false},
  {pattern: '!shut/**', dir: 'open', prunes: false},
]

/**
 * Where a stylesheet may stand inside a directory the walk is about to skip.
 * Every one has to be excluded already for skipping to be sound, a prune
 * being an optimisation over what the report holds and never a second opinion
 * about it. One opens with a dot, which a wildcard passes over unless told
 * not to.
 * @type {Array.<string>}
 */
const COVERED = [
  'sheet.xsl', 'under/sheet.xsl', 'under/deeper/sheet.xsl',
  '.hidden/sheet.xsl',
]

/**
 * A stylesheet nothing about its content matters in, for a run whose subject
 * is which files were read.
 * @type {string}
 */
const CLEAN = 'test/resources/excluded/sheet.xsl'

/**
 * The runs that meet a stylesheet nobody may open beside one they report:
 * what each is, and the arguments it takes from the directory and the shut
 * file. A walk and a file named outright both reach the read (#1486).
 * @type {Array.<{run: string, args: function(string, string): Array.<string>}>}
 */
const REFUSED = [
  {run: 'a walk', args: (dir) => [dir]},
  {run: 'a fix', args: (dir) => ['--fix', dir]},
  {run: 'a run naming it', args: (dir, shut) => [path.join(dir, 'kept.xsl'), shut]},
]

/**
 * What a run under a configuration naming a public glob only a local variable
 * answers to says of it, by what the run is handed: the project, which it
 * walks and so names the glob, or one stylesheet in it, which says nothing of
 * a glob (#1157, #1158).
 * @type {Array.<Array>}
 */
const PUBLISHED = [
  ['', true, 'the project walked'],
  ['kept.xsl', false, 'one stylesheet named'],
]

/**
 * What an `exclude:` glob reached, and so which one a run has cause to name.
 * Either door meets one — the walk, which leaves a directory unopened and so
 * hands the filter nothing from it, or the filter, which drops a file — and
 * only a pattern neither met, over a run that walked at all, has excluded
 * nothing (#923, #951).
 * @type {Array.<{name: string, pattern: string, subject: string,
 *  buried: boolean, warned: boolean}>}
 */
const REACHING = [
  {
    name: 'should warn about an exclusion that reaches nothing',
    pattern: 'nowhere/**',
    subject: 'dir',
    buried: false,
    warned: true,
  },
  {
    name: 'should stay quiet about an exclusion that drops a file',
    pattern: '*.xsl',
    subject: 'dir',
    buried: false,
    warned: false,
  },
  {
    name: 'should stay quiet about an exclusion that shuts a directory',
    pattern: 'shut/**',
    subject: 'dir',
    buried: true,
    warned: false,
  },
  {
    name: 'should stay quiet about an exclusion no walk was asked for',
    pattern: 'nowhere/**',
    subject: 'file',
    buried: false,
    warned: false,
  },
]

/**
 * What a run narrowed by `--only` and the `only:` of its configuration
 * reports: the flags, the configuration, and the checks left in the report.
 * A suppression outranks a choice however either is spelled, and a flag
 * replaces the choice a configuration makes rather than adding to it (#1030).
 * Either flag takes a comma-separated list as readily as a repeat (#1161).
 * @type {Array.<Array>}
 */
const CHOICES = [
  [['--only=short', '--only=unused'], '',
    ['short-names', 'unused-named-template'], 'two flags'],
  [['--only=short', '--only=unused', '--suppress=short-names'], '',
    ['unused-named-template'], 'a flag the run also suppresses'],
  [['--only=short-names', '--suppress=short-names'], '',
    [], 'the one chosen check suppressed'],
  [[], 'only:\n  - short-names\n', ['short-names'], 'the config'],
  [['--only=unused'], 'only:\n  - short-names\n',
    ['unused-named-template'], 'a flag replacing the config'],
  [['--suppress=short-names'], 'only:\n  - short\n  - unused\n',
    ['unused-named-template'], 'the config beside a suppressing flag'],
  [['--only=short-names'], 'rules:\n  short-names: off\n',
    [], 'a flag choosing a check the config turns off'],
  [['--only=short,unused'], '',
    ['short-names', 'unused-named-template'], 'one flag listing two'],
  [['--only=short,unused', '--suppress=short-names,starts-with'], '',
    ['unused-named-template'], 'a suppression listing two'],
]

/**
 * A run whose `--only` or `--suppress` holds a substring no check name holds:
 * the flags and the substring it names. It refuses to run, since one typo
 * would otherwise narrow it to nothing and read as a clean report (#1161).
 * @type {Array.<Array>}
 */
const UNMATCHED = [
  [['--only=unused-variable,unused-param'], 'unused-param', 'a choice'],
  [['--suppress=short-names,qwerty'], 'qwerty', 'a suppression'],
  [['--only=short-names,'], '', 'a choice ending on a stray comma'],
]

/**
 * What a run over one stylesheet reports under each way the command line and
 * the configuration file name a preset: the flags, the file, the checks left
 * in the report, and the way. A run names none and reports `recommended`; a
 * flag outranks the file, a check the file names exactly joins the run, and
 * a glob re-grades only the checks already in it (#1094).
 * @type {Array.<Array>}
 */
const PRESETED = [
  [[], '', ['unused-function'], 'nothing named'],
  [['--preset=all'], '', ['unused-function', 'short-names', 'unused-variable'],
    'the flag'],
  [[], 'preset: all\n', ['unused-function', 'short-names', 'unused-variable'],
    'the config'],
  [['--preset=recommended'], 'preset: all\n', ['unused-function'],
    'a flag outranking the config'],
  [[], 'rules:\n  short-names: warning\n', ['unused-function', 'short-names'],
    'a check the config re-grades'],
  [[], 'rules:\n  unused-function: off\n', [],
    'a check of the preset the config turns off'],
  [[], 'rules:\n  "*": warning\n', ['unused-function'],
    'a glob re-grading every check'],
  [[], 'rules:\n  "unused-*": error\n', ['unused-function'],
    'a glob re-grading the dead code'],
  [[], 'rules:\n  "*": warning\n  short-names: error\n',
    ['unused-function', 'short-names'], 'a check named exactly beside a glob'],
  [['--preset=all'], 'rules:\n  "*": warning\n',
    ['unused-function', 'short-names', 'unused-variable'],
    'a glob over the whole catalog'],
]

/**
 * What a run prints to stderr over a configuration holding a problem of each
 * kind: the configuration, the lines, and the way. The file's problems are
 * printed before its own `log-level` takes hold and a rule naming no check
 * after, so a file raising the level to `error` silences that one alone
 * (#1128).
 * @type {Array.<Array>}
 */
const TROUBLED = [
  [
    'test/resources/presets/troubled.yml',
    [
      `[WARNING] Unknown key 'bogus' in .xslint.yml`,
      [
        `[WARNING] Invalid severity 'loud' for rule 'short-names' in`,
        '.xslint.yml, use one of off, warning, error',
      ].join(' '),
      [
        `[WARNING] Value of 'exclude' in .xslint.yml must be a list of`,
        'strings, ignoring it',
      ].join(' '),
      `[WARNING] Rule 'no-such-rule' in configuration does not exist`,
      [
        '[INFO] Directories and files to process:',
        'test/resources/presets/a-short-name-beside-dead-code.xsl',
      ].join(' '),
      '[INFO] Processed files: 1',
      '[INFO] Defects found: 1',
      '',
    ],
    'the level left alone',
  ],
  [
    'test/resources/presets/troubled-quietly.yml',
    [`[WARNING] Unknown key 'bogus' in .xslint.yml`, ''],
    'the level the file raises',
  ],
]

describe('xslint', function() {
  it('should print its own version', function() {
    const stdout = runXslint(['--version'])
    assert.equal(version.what + '\n', stdout)
  })
  it('should print help screen', function() {
    const stdout = runXslint(['--help'])
    assert.ok(stdout.includes('Usage: xslint'))
    assert.ok(stdout.includes(version.what))
    assert.ok(stdout.includes(version.when))
  })
  it('should set log level', function() {
    const stdout = runXslint(['--preset', 'all', 'src', '--log-level=debug'])
    assert.ok(stdout.includes('Log level set to \'debug\''))
  })
  it('should print some violations in xsl file', function() {
    const stdout = runXslint(['--preset', 'all', 'test/resources/stylesheets/xsl-with-some-violations.xsl'])
    const expected = [
      'Processed files: 1',
      '(16:3) A variable or parameter is assigned via a nested xsl:value-of instead of the select attribute. Use select syntax instead. (setting-value-of-variable-incorrectly)',
      '(16:3) A variable, parameter, function, or template has a single-character name. Use a descriptive name that reveals intent. (short-names)',
      '(31:24) A pattern alternative opens with //, which at most demands a document-node root. Drop it, and set an explicit priority if the template must rank as before. (starts-with-double-slash)',
      '(45:3) A named template is never invoked via xsl:call-template from anything that runs. Remove it or call it. (unused-named-template)',
    ]
    expected.forEach((str) => assert.ok(stdout.includes(str)))
  })
  it('should print less violations in xsl file', function() {
    const stdout = runXslint([
      '--preset', 'all',
      'test/resources/stylesheets/xsl-with-some-violations.xsl',
      '--suppress=empty-content-in-instructions',
      '--suppress=starts-with-double-slash',
    ])
    assert.ok(stdout.includes('Processed files: 1'))
    const absented = [
      'empty-content-in-instructions',
      'starts-with-double-slash',
    ]
    absented.forEach((str) => assert.ok(!stdout.includes(str)))
  })
  it('should print no violations in xsl file', function() {
    const stdout = runXslint(['--preset', 'all', 'test/resources/stylesheets/xsl-with-no-violations.xsl']);
    ['Processed files: 1', 'No defects found'].forEach((expected) => assert.ok(stdout.includes(expected)))
  })
  it('should test all files', function() {
    const stdout = runXslint([
      '--preset', 'all',
      'test/resources/stylesheets/xsl-with-some-violations.xsl',
      'test/resources/stylesheets/xsl-with-no-violations.xsl',
    ])
    const expected = [
      'test/resources/stylesheets/xsl-with-some-violations.xsl',
      'test/resources/stylesheets/xsl-with-no-violations.xsl',
    ]
    expected.forEach((str) => assert.ok(stdout.includes(str.split(path.sep).join('/'))))
    assert.ok(stdout.includes('Processed files: 2'))
  })
  it('should test all directories', function() {
    const stdout = runXslint([
      '--preset', 'all',
      'test/resources/stylesheets',
      'test/resources/templates',
    ])
    const expected = [
      'test/resources/stylesheets',
      'test/resources/templates',
    ]
    expected.forEach((str) => assert.ok(stdout.includes(`${path.resolve(process.cwd(), str)}`)))
    assert.ok(stdout.includes('Processed files: 4'))
  })
  it('should test all files and directories', function() {
    const stdout = runXslint([
      '--preset', 'all',
      'test/resources/stylesheets',
      'test/resources/templates/xsl-with-no-violations.xsl',
      'test/resources/reports',
      'test/resources/templates/xsl-with-some-violations.xsl',
    ])
    const expected = [
      'test/resources/stylesheets',
      'test/resources/templates/xsl-with-some-violations.xsl',
      'test/resources/reports',
      'test/resources/templates/xsl-with-no-violations.xsl',
    ]
    expected.forEach((str) => assert.ok(stdout.includes(`${str.replace(/\\/g, '/')}`)))
    assert.ok(stdout.includes('Processed files: 6'))
  })
  it('should test default directory', function() {
    const stdout = runXslint(['--preset', 'all'])
    assert.ok(stdout.includes('Directories and files to process: .'))
    assert.ok(/Processed files: [1-9]\d*/.test(stdout))
  })
  it('should test empty suppress', function() {
    const stdout = runXslint([
      '--preset', 'all',
      'test/resources/stylesheets/xsl-with-some-violations.xsl',
      '--suppress=',
    ])
    const expected = [
      'Processed files: 1',
      '(16:3) A variable or parameter is assigned via a nested xsl:value-of instead of the select attribute. Use select syntax instead. (setting-value-of-variable-incorrectly)',
      '(16:3) A variable, parameter, function, or template has a single-character name. Use a descriptive name that reveals intent. (short-names)',
      '(31:24) A pattern alternative opens with //, which at most demands a document-node root. Drop it, and set an explicit priority if the template must rank as before. (starts-with-double-slash)',
      '(45:3) A named template is never invoked via xsl:call-template from anything that runs. Remove it or call it. (unused-named-template)',
    ]
    assert.ok(stdout.includes('Empty suppress is incorrect. Delete this "--suppress" or use another one.'))
    expected.forEach((str) => assert.ok(stdout.includes(str)))
  })
  UNMATCHED.forEach(([flags, piece, what]) => {
    it(`should fail on ${what} naming no check`, function() {
      assert.equal(
        xslintStatus([
          'test/resources/stylesheets/xsl-with-some-violations.xsl', ...flags,
        ]),
        1,
        `ran over ${what} naming no check and left with a zero`,
      )
    })
    it(`should name the substring of ${what} naming no check`, function() {
      assert.match(
        xslintStreams([
          'test/resources/stylesheets/xsl-with-some-violations.xsl', ...flags,
          '--log-level=error',
        ]).stderr,
        new RegExp(`'${piece}' names no check, fix or drop it`),
        `failed on ${what} naming no check without naming its substring`,
      )
    })
  })
  it('should test non-existing directory', function() {
    const dir = 'non-existing-directory'
    const stdout = runXslint(['--preset', 'all', dir])
    assert.ok(stdout.includes(`File or directory ${path.resolve(process.cwd(), dir)} does not exist`))
  })
  it('should test non-existing file', function() {
    const file = 'non-existing-file.xsl'
    const stdout = runXslint(['--preset', 'all', file])
    assert.ok(stdout.includes(`File or directory ${path.resolve(process.cwd(), file)} does not exist`))
  })
  it('should test non-existing file and directory', function() {
    const file = 'non-existing-file.xsl'
    const dir = 'non-existing-directory'
    const stdout = runXslint(['--preset', 'all', file, dir])
    assert.ok(stdout.includes(`File or directory ${path.resolve(process.cwd(), file)} does not exist`))
    assert.ok(stdout.includes(`File or directory ${path.resolve(process.cwd(), dir)} does not exist`))
  })
  SPELLINGS.forEach((suffix) => {
    it(`should read a stylesheet named ${suffix}`, function() {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xslint-'))
      const file = path.join(dir, `named${suffix}`)
      fs.copyFileSync(SPELLED.file, file)
      const printed = runXslint(['--preset', 'all', file])
      fs.rmSync(dir, {recursive: true, force: true})
      assert.deepEqual(
        drawn(printed),
        SPELLED.drawn,
        [
          `xslint drew nothing over a stylesheet named ${suffix}, so the same`,
          'bytes read as four defects under one name and as a clean file',
          'under the other (#924)',
        ].join(' '),
      )
    })
  })
  it('should read every suffix the discovery admits', function() {
    assert.deepEqual(
      SUFFIXES,
      SPELLINGS,
      [
        'discovery reads a suffix no row above names, or has stopped reading',
        'one they do, so the rows asserting a stylesheet is found under its',
        'own name are judging a list the code no longer holds (#924)',
      ].join(' '),
    )
  })
  it('should warn about a named file no suffix admits', function() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xslint-'))
    const file = path.join(dir, 'named.txt')
    fs.copyFileSync(SPELLED.file, file)
    const printed = runXslint(['--preset', 'all', file])
    fs.rmSync(dir, {recursive: true, force: true})
    assert.ok(
      printed.includes(`File ${file} was not read`),
      [
        'a stylesheet named on the command line under a suffix nothing reads',
        'is skipped without a word, so the run says "No defects found" and',
        'leaves with a zero (#924)',
      ].join(' '),
    )
  })
  it('should stay quiet about a file a walk stepped over', function() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xslint-'))
    fs.copyFileSync(SPELLED.file, path.join(dir, 'named.txt'))
    const printed = runXslint(['--preset', 'all', dir])
    fs.rmSync(dir, {recursive: true, force: true})
    assert.ok(
      !printed.includes('was not read'),
      [
        'a directory walk complains about every file that is not a',
        'stylesheet, so a run over a repository buries its report under one',
        'warning per file nobody asked it to read (#924)',
      ].join(' '),
    )
  })
  REFUSED.forEach(({run, args}) => {
    it(`should report the stylesheets beside one ${run} may not open`, function() {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xslint-'))
      const shut = path.join(dir, 'shut.xsl')
      fs.copyFileSync(SPELLED.file, path.join(dir, 'kept.xsl'))
      fs.copyFileSync(CLEAN, shut)
      fs.chmodSync(shut, 0o000)
      let opens = true
      try {
        fs.readFileSync(shut)
      } catch {
        opens = false
      }
      if (opens) {
        fs.rmSync(dir, {recursive: true, force: true})
        this.skip()
      }
      const printed = runXslint(['--preset', 'all', ...args(dir, shut)])
      fs.rmSync(dir, {recursive: true, force: true})
      assert.ok(
        [
          `[WARNING] File ${shut} was not read, the system refusing it with EACCES`,
          'Processed files: 1',
          '(short-names)',
        ].every((line) => printed.includes(line)),
        [
          'one stylesheet the run may not open threw out of the read, so the',
          'report of every stylesheet beside it was lost to a stack trace (#1486)',
        ].join(' '),
      )
    })
  })
  it('should refuse a byte UTF-8 cannot read and keep a replacement character', function() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xslint-'))
    const read = (...parts) => fs.readFileSync(
      path.join(__dirname, 'resources', ...parts), 'utf-8',
    )
    const latin = (text) => Buffer.from(
      text.replace('\uFFFD', '\u00E9'), 'latin1',
    )
    const sheet = read('entities', 'behind-a-replacement-character.xsl')
    const entity = read('entities', 'replacement.ent')
    const files = [
      ['replaced.xsl', read('encoding', 'replaced.xsl')],
      ['undecodable.xsl', latin(read('encoding', 'replaced.xsl'))],
      ['brought.xsl', sheet],
      ['replacement.ent', entity],
      ['undecodable-entity.xsl', sheet.replace('replacement', 'undecodable')],
      ['undecodable.ent', latin(entity)],
    ]
    files.forEach(
      ([name, held]) => fs.writeFileSync(path.join(dir, name), held),
    )
    const printed = runXslint(['--preset', 'all', dir])
    fs.rmSync(dir, {recursive: true, force: true})
    assert.deepStrictEqual(
      printed.split('\n')
        .filter((line) => line.endsWith('(malformed-stylesheet)'))
        .map((line) => /[\w-]+\.xsl\(\d+:\d+\)/.exec(line)[0])
        .sort(),
      ['undecodable-entity.xsl(8:1)', 'undecodable.xsl(8:16)'],
      [
        'a written U+FFFD was refused as malformed, or a byte UTF-8 cannot',
        'read, in a stylesheet or a file its parameter entity brings in, was',
        'not refused where it stands (#1547)',
      ].join(' '),
    )
  })
  it('should report the stylesheets beside a directory the run may not list', function() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xslint-'))
    const locked = ['named', 'tree/locked', 'tree/open/deeper'].map(
      (sub) => path.join(dir, sub),
    )
    for (const sub of locked) {
      fs.mkdirSync(sub, {recursive: true})
      fs.copyFileSync(CLEAN, path.join(sub, 'buried.xsl'))
    }
    fs.copyFileSync(SPELLED.file, path.join(dir, 'tree', 'kept.xsl'))
    locked.forEach((sub) => fs.chmodSync(sub, 0o000))
    let refusal
    try {
      fs.readdirSync(locked[0])
    } catch (error) {
      refusal = error.code
    }
    let printed = ''
    if (refusal !== undefined) {
      printed = runXslint(['--preset', 'all', locked[0], path.join(dir, 'tree')])
    }
    locked.forEach((sub) => fs.chmodSync(sub, 0o755))
    fs.rmSync(dir, {recursive: true, force: true})
    if (refusal === undefined) {
      this.skip()
    }
    assert.ok(
      [
        ...locked.map(
          (sub) => `[WARNING] Directory ${sub} was not read, the system refusing it with ${refusal}`,
        ),
        'Processed files: 1',
        '(short-names)',
      ].every((line) => printed.includes(line)),
      [
        'one directory the run may not list threw out of the walk, so the',
        'report of every stylesheet beside it was lost to a stack trace (#1525)',
      ].join(' '),
    )
  })
  it('should lint every stylesheet under a directory whose ignore file the run may not read', function() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xslint-'))
    const ignore = path.join(dir, '.gitignore')
    fs.mkdirSync(path.join(dir, 'reports'))
    fs.copyFileSync(CLEAN, path.join(dir, 'reports', 'buried.xsl'))
    fs.copyFileSync(CLEAN, path.join(dir, 'kept.xsl'))
    fs.writeFileSync(ignore, 'reports/\n')
    fs.chmodSync(ignore, 0o000)
    let refusal
    try {
      fs.readFileSync(ignore)
    } catch (error) {
      refusal = error.code
    }
    let ran = {status: 0, stdout: '', stderr: ''}
    if (refusal !== undefined) {
      ran = spawnXslint([dir])
    }
    fs.chmodSync(ignore, 0o644)
    fs.rmSync(dir, {recursive: true, force: true})
    if (refusal === undefined) {
      this.skip()
    }
    assert.deepEqual(
      [
        ran.status,
        [
          `[WARNING] File ${ignore} was not read, the system refusing it with ${refusal}`,
          'Processed files: 2',
        ].filter((line) => !`${ran.stdout}${ran.stderr}`.includes(line)),
      ],
      [0, []],
      [
        'an ignore file the run may not read threw out of the walk, so no',
        'stylesheet under it was linted and the run died on a stack trace (#1536)',
      ].join(' '),
    )
  })
  it('should report the stylesheets beside one no decoder reads', function() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xslint-'))
    const odd = path.join(dir, 'odd.xsl')
    fs.copyFileSync(SPELLED.file, path.join(dir, 'kept.xsl'))
    fs.writeFileSync(
      odd,
      fs.readFileSync(
        path.join(__dirname, 'resources', 'encoding', 'cafe.xsl'), 'utf-8',
      ).replace('"UTF-8"', '"UTF-32"'),
    )
    const printed = runXslint(['--preset', 'all', dir])
    fs.rmSync(dir, {recursive: true, force: true})
    assert.ok(
      [
        `[WARNING] File ${odd} was not read, its encoding UTF-32 being one xslint cannot decode`,
        'Processed files: 1',
        '(short-names)',
      ].every((line) => printed.includes(line)),
      [
        'a stylesheet declaring an encoding no decoder knows threw out of the',
        'read, so the report of every stylesheet beside it was lost (#1445)',
      ].join(' '),
    )
  })
  it('should report a stylesheet whose entity file no decoder reads', function() {
    const sheet = path.resolve(
      __dirname, 'resources', 'entities', 'behind-an-undecodable-entity.xsl',
    )
    const printed = runXslint(['--preset', 'all', sheet, SPELLED.file])
    assert.ok(
      [
        `[WARNING] File ${path.join(path.dirname(sheet), 'undecodable.ent')} was not read, its encoding UTF-32 being one xslint cannot decode`,
        'Processed files: 2',
        '(unabbreviated-axis)',
        '(short-names)',
      ].every((line) => printed.includes(line)),
      [
        'an entity file declaring an encoding no decoder knows threw out of',
        'the read of the sheet naming it, so no report came out at all (#1445)',
      ].join(' '),
    )
  })
  it('should warn once of an entity file several sheets share', function() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xslint-'))
    const entities = path.join(__dirname, 'resources', 'entities')
    fs.copyFileSync(
      path.join(entities, 'undecodable.ent'), path.join(dir, 'undecodable.ent'),
    )
    for (const name of ['a.xsl', 'b.xsl', 'c.xsl']) {
      fs.copyFileSync(
        path.join(entities, 'behind-an-undecodable-entity.xsl'),
        path.join(dir, name),
      )
    }
    const printed = runXslint(['--preset', 'all', dir])
    fs.rmSync(dir, {recursive: true, force: true})
    assert.equal(
      printed.split('\n').filter(
        (line) => line.includes('undecodable.ent was not read'),
      ).length,
      1,
      'warns of one entity file once for every sheet naming it (#1445)',
    )
  })
  it('should refuse a byte past 0x7F in a US-ASCII stylesheet and leave it unfixed', function() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xslint-'))
    const file = path.join(dir, 'ascii.xsl')
    const bytes = Buffer.from(
      fs.readFileSync(
        path.join(__dirname, 'resources', 'encoding', 'cafe.xsl'), 'utf-8',
      ).replace('"UTF-8"', '"US-ASCII"'),
      'latin1',
    )
    fs.writeFileSync(file, bytes)
    const printed = runXslint(['--preset', 'all', '--fix', dir])
    const after = fs.readFileSync(file)
    fs.rmSync(dir, {recursive: true, force: true})
    assert.ok(
      printed.includes(`${file}(8:18)`) &&
        printed.includes('(malformed-stylesheet)') && after.equals(bytes),
      [
        'a byte past 0x7F in a US-ASCII stylesheet read as a replacement',
        'character the parse accepts, so it linted clean and a fix wrote 0xFD',
        'over it (#1445)',
      ].join(' '),
    )
  })
  it('should refuse a byte its encoding cannot read where it stands', function() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xslint-'))
    const cafe = fs.readFileSync(
      path.join(__dirname, 'resources', 'encoding', 'cafe.xsl'), 'utf-8',
    )
    const spellings = [
      ['sjis.xsl', 'Shift_JIS', '\u0081', 'latin1', ''],
      ['iso3.xsl', 'ISO-8859-3', '\u00A5', 'latin1', ''],
      ['utf16.xsl', 'UTF-16', '\uD800', 'utf16le', '\uFEFF'],
    ]
    for (const [name, label, flaw, spelling, mark] of spellings) {
      fs.writeFileSync(
        path.join(dir, name),
        Buffer.from(
          `${mark}${cafe.replace('"UTF-8"', `"${label}"`).replace('é', flaw)}`,
          spelling,
        ),
      )
    }
    const ran = spawnXslint(['--preset', 'all', dir])
    fs.rmSync(dir, {recursive: true, force: true})
    assert.deepStrictEqual(
      {
        status: ran.status,
        places: `${ran.stdout}${ran.stderr}`.split('\n')
          .filter((line) => line.endsWith('(malformed-stylesheet)'))
          .map((line) => /[\w-]+\.xsl\(\d+:\d+\)/.exec(line)[0])
          .sort(),
      },
      {
        status: 1,
        places: ['iso3.xsl(8:18)', 'sjis.xsl(8:18)', 'utf16.xsl(8:18)'],
      },
      [
        'a stylesheet holding a byte its encoding cannot read was left unread',
        'with a warning, so the run passed it clean (#1445)',
      ].join(' '),
    )
  })
  it('should read an entity file in the encoding it declares', function() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xslint-'))
    const entities = path.join(__dirname, 'resources', 'entities')
    const sheet = fs.readFileSync(
      path.join(entities, 'behind-a-replacement-character.xsl'), 'utf-8',
    )
    const entity = fs.readFileSync(path.join(entities, 'declared.ent'), 'utf-8')
    const sixteen = entity.replace('"UTF-8"', '"UTF-16"')
    const spellings = [
      ['latin', Buffer.from(entity.replace('"UTF-8"', '"ISO-8859-1"'), 'latin1')],
      ['little', Buffer.from(`\uFEFF${sixteen}`, 'utf16le')],
      ['big', Buffer.from(`\uFEFF${sixteen}`, 'utf16le').swap16()],
      ['unmarked-little', Buffer.from(sixteen, 'utf16le')],
      ['unmarked-big', Buffer.from(sixteen, 'utf16le').swap16()],
    ]
    for (const [name, bytes] of spellings) {
      fs.writeFileSync(path.join(dir, `${name}.ent`), bytes)
      fs.writeFileSync(
        path.join(dir, `${name}.xsl`), sheet.replace('replacement', name),
      )
    }
    const printed = runXslint(['--preset', 'all', dir])
    fs.rmSync(dir, {recursive: true, force: true})
    assert.deepStrictEqual(
      printed.split('\n').filter(
        (line) => line.includes('malformed-stylesheet') ||
          line.includes('Processed files'),
      ),
      ['[INFO] Processed files: 5'],
      [
        'an entity file in Latin-1 or UTF-16 was read as UTF-8, so the sheet',
        'bringing it in was refused as malformed (#1445)',
      ].join(' '),
    )
  })
  it('should report the defects of a stylesheet a fix may not write', function() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xslint-'))
    const shut = path.join(dir, 'shut.xsl')
    for (const name of ['open.xsl', 'shut.xsl']) {
      fs.copyFileSync(
        'test/resources/fix/count-compared-to-zero.xsl', path.join(dir, name),
      )
    }
    fs.chmodSync(shut, 0o444)
    let refusal
    try {
      fs.appendFileSync(shut, '')
    } catch (error) {
      refusal = error.code
    }
    if (refusal === undefined) {
      fs.rmSync(dir, {recursive: true, force: true})
      this.skip()
    }
    const printed = runXslint(['--only', 'count-compared-to-zero', '--fix', dir])
    fs.rmSync(dir, {recursive: true, force: true})
    assert.ok(
      [
        `[WARNING] File ${shut} was not written, the system refusing it with ${refusal}`,
        'Fixed 3 defects in 1 files',
        'Defects found: 3',
        `${shut}(10:29)`,
      ].every((line) => printed.includes(line)),
      [
        'a stylesheet the fix may not write threw out of the write, or had its',
        'defects counted as fixed while the disk still holds them (#1502)',
      ].join(' '),
    )
  })
  it('should report every import the disk holds no file for', function() {
    assert.equal(
      runXslint([
        'test/resources/hrefs/importing.xsl',
        'test/resources/hrefs/declared.xsl',
      ]).split('(broken-href)').length - 1,
      7,
      [
        'reported other than the seven relative hrefs naming no file, where a',
        'URL, an absolute path, a plugin, a fragment and a backslashed path',
        'are a catalog\'s or a processor\'s to resolve (#209), and four of',
        'them are spelled with entities, one a parameter entity\'s file',
        'declares (#1554)',
      ].join(' '),
    )
  })
  it('should lint the parseable stylesheets and report the malformed ones', function() {
    const stdout = runXslint(['--preset', 'all', 'test/resources/malformed']);
    [
      'Processed files: 3',
      'bad.xsl(8:13)',
      'unbound.xsl(6:1) The stylesheet uses a namespace prefix',
      'malformed-stylesheet',
      'good.xsl',
      'invalid-xpath-expression',
    ].forEach((str) => assert.ok(stdout.includes(str)))
  })
  it('should exit zero when only warnings are found', function() {
    const status = xslintStatus([
      '--preset', 'all',
      'test/resources/stylesheets/xsl-with-some-violations.xsl',
    ])
    assert.equal(status, 0)
  })
  it('should exit one when warnings exceed the budget', function() {
    const status = xslintStatus([
      '--preset', 'all',
      'test/resources/stylesheets/xsl-with-some-violations.xsl',
      '--max-warnings=0',
    ])
    assert.equal(status, 1)
  })
  it('should exit zero when warnings stay within the budget', function() {
    const status = xslintStatus([
      '--preset', 'all',
      'test/resources/stylesheets/xsl-with-some-violations.xsl',
      '--max-warnings=10',
    ])
    assert.equal(status, 0)
  })
  it('should refuse a max-warnings value that is not an integer', function() {
    const status = xslintStatus([
      '--preset', 'all',
      'test/resources/stylesheets/xsl-with-some-violations.xsl',
      '--max-warnings=ten',
    ])
    assert.notEqual(status, 0, 'the run passed with a bad max-warnings value')
  })
  it('should exit one when an error is found', function() {
    const status = xslintStatus([
      '--preset', 'all',
      'test/resources/malformed/bad.xsl',
      '--max-warnings=100',
    ])
    assert.equal(status, 1)
  })
  it('should print defects to stdout', function() {
    const streams = xslintStreams([
      '--preset', 'all',
      'test/resources/stylesheets/xsl-with-some-violations.xsl',
    ])
    assert.ok(streams.stdout.includes('short-names'))
  })
  it('should print progress logs to stderr', function() {
    const streams = xslintStreams([
      '--preset', 'all',
      'test/resources/stylesheets/xsl-with-some-violations.xsl',
    ])
    assert.ok(streams.stderr.includes('Processed files: 1'))
  })
  it('should keep progress logs out of stdout', function() {
    const streams = xslintStreams([
      '--preset', 'all',
      'test/resources/stylesheets/xsl-with-some-violations.xsl',
    ])
    assert.ok(!streams.stdout.includes('Processed files'))
  })
  it('should suppress informational logs when quiet', function() {
    const streams = xslintStreams([
      '--preset', 'all',
      'test/resources/stylesheets/xsl-with-some-violations.xsl',
      '--quiet',
    ])
    assert.ok(!streams.stderr.includes('Processed files'))
  })
  CHOICES.forEach(([flags, content, expected, what]) => {
    it(`should report only the chosen checks for ${what}`, function() {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xslint-'))
      const cfg = path.join(dir, '.xslint.yml')
      fs.writeFileSync(cfg, content)
      const {stdout} = xslintStreams([
        '--preset', 'all',
        'test/resources/stylesheets/xsl-with-some-violations.xsl',
        '--format=json', `--config=${cfg}`, ...flags,
      ])
      fs.rmSync(dir, {recursive: true, force: true})
      assert.deepEqual(
        JSON.parse(stdout).map((defect) => defect.rule),
        expected,
        [
          `cannot report anything but ${expected.join(', ') || 'nothing'}`,
          `for ${what}, a narrowed run leaving out every check it names not`,
        ].join(' '),
      )
    })
  })
  PRESETED.forEach(([flags, content, expected, what]) => {
    it(`should report the checks of the preset for ${what}`, function() {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xslint-'))
      const cfg = path.join(dir, '.xslint.yml')
      fs.writeFileSync(cfg, content)
      const {stdout} = xslintStreams([
        'test/resources/presets/a-short-name-beside-dead-code.xsl',
        '--format=json', `--config=${cfg}`, ...flags,
      ])
      fs.rmSync(dir, {recursive: true, force: true})
      assert.deepEqual(
        JSON.parse(stdout).map((defect) => defect.rule),
        expected,
        [
          `cannot report anything but ${expected.join(', ') || 'nothing'}`,
          `for ${what}, the preset a run starts from being the one the flag`,
          'names, else the one the file names, else recommended',
        ].join(' '),
      )
    })
  })
  it('should fail on a preset that does not exist', function() {
    assert.equal(
      xslintStatus([
        'test/resources/presets/a-short-name-beside-dead-code.xsl',
        '--preset=everything',
      ]),
      1,
      'ran over a preset naming no check list and left with a zero',
    )
  })
  it('should name the preset it cannot find', function() {
    assert.match(
      xslintStreams([
        'test/resources/presets/a-short-name-beside-dead-code.xsl',
        '--preset=everything',
      ]).stderr,
      /Preset 'everything' does not exist, use one of recommended, all/,
      'failed on a preset it cannot find without naming it',
    )
  })
  it('should refuse a preset that does not exist before it walks a path', function() {
    assert.doesNotMatch(
      xslintStreams([
        'test/resources/presets/a-short-name-beside-dead-code.xsl',
        '--preset=everything', '--log-level=info',
      ]).stderr,
      /Directories and files to process/,
      'walked the paths before refusing a preset naming no check list',
    )
  })
  it('should name every preset in its help screen', function() {
    const stdout = runXslint(['--help'])
    assert.deepEqual(
      Object.keys(PRESETS).filter((name) => !stdout.includes(name)),
      [],
      'the help screen leaves out a preset a run may start from',
    )
  })
  TROUBLED.forEach(([cfg, expected, what]) => {
    it(`should print the problems of a configuration under ${what}`, function() {
      assert.deepEqual(
        xslintStreams([
          'test/resources/presets/a-short-name-beside-dead-code.xsl',
          `--config=${cfg}`,
        ]).stderr.split(/\r?\n/),
        expected,
        [
          `cannot print anything but what it printed before #1128 under ${what},`,
          'the problems of a configuration being logged where they were',
        ].join(' '),
      )
    })
  })
  it('should disable a rule named off in the config file', function() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xslint-'))
    const cfg = path.join(dir, '.xslint.yml')
    fs.writeFileSync(cfg, 'rules:\n  short-names: off\n')
    const streams = xslintStreams([
      '--preset', 'all',
      'test/resources/stylesheets/xsl-with-some-violations.xsl',
      `--config=${cfg}`,
    ])
    fs.rmSync(dir, {recursive: true, force: true})
    assert.ok(!streams.stdout.includes('short-names'))
  })
  it('should fail when the config promotes a warning to an error', function() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xslint-'))
    const cfg = path.join(dir, '.xslint.yml')
    fs.writeFileSync(cfg, 'rules:\n  short-names: error\n')
    const status = xslintStatus([
      '--preset', 'all',
      'test/resources/stylesheets/xsl-with-some-violations.xsl',
      `--config=${cfg}`,
    ])
    fs.rmSync(dir, {recursive: true, force: true})
    assert.equal(status, 1)
  })
  it('should skip files matched by a config exclude glob', function() {
    const streams = xslintStreams([
      '--preset', 'all',
      'test/resources/excluded',
      '--config=test/resources/excluded/.xslint.yml',
    ])
    assert.ok(streams.stderr.includes('Processed files: 0'))
  })
  PRUNING.forEach(({pattern, dir, prunes}) => {
    it(`should answer ${prunes} to leaving ${dir} unopened under ${pattern}`,
      function() {
        const base = path.resolve(os.tmpdir(), 'yard')
        assert.equal(
          pruned(path.join(base, dir), [pattern], base),
          prunes,
          [
            `the walk reads ${pattern} as covering ${dir} or as leaving it`,
            'open, against what the row says, and which of the two decides',
            'whether an exclusion costs the whole walk or nothing (#923)',
          ].join(' '),
        )
      })
  })
  it('should never leave unopened a directory holding a file it reports',
    function() {
      const base = path.resolve(os.tmpdir(), 'yard')
      assert.deepEqual(
        PRUNING
          .filter(({pattern, dir}) => pruned(
            path.join(base, dir), [pattern], base,
          ))
          .filter(({pattern, dir}) => COVERED.some((name) => !excluded(
            path.join(base, dir, name), [pattern], base,
          )))
          .map(({pattern, dir}) => `${pattern} over ${dir}`),
        [],
        [
          'a pattern the walk skips a directory on leaves a stylesheet under',
          'it in the report, so the run would answer with fewer defects than',
          'the same configuration read as a filter (#923)',
        ].join(' '),
      )
    })
  it('should never open a directory the config excludes', function() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xslint-'))
    const shut = path.join(dir, 'shut')
    fs.mkdirSync(shut)
    fs.copyFileSync(CLEAN, path.join(shut, 'buried.xsl'))
    fs.copyFileSync(CLEAN, path.join(dir, 'kept.xsl'))
    const cfg = path.join(dir, '.xslint.yml')
    fs.writeFileSync(cfg, 'exclude:\n  - "shut/**"\n')
    fs.chmodSync(shut, 0o000)
    let opens = true
    try {
      fs.readdirSync(shut)
    } catch {
      opens = false
    }
    if (opens) {
      fs.chmodSync(shut, 0o755)
      fs.rmSync(dir, {recursive: true, force: true})
      this.skip()
    }
    const streams = xslintStreams(['--preset', 'all', dir, `--config=${cfg}`])
    fs.chmodSync(shut, 0o755)
    fs.rmSync(dir, {recursive: true, force: true})
    assert.ok(
      streams.stderr.includes('Processed files: 1'),
      [
        'the run opened a directory every pattern of its configuration',
        'covers, which is the whole of what an exclusion used to cost: this',
        'one cannot be read at all, so reaching it is the failure (#923)',
      ].join(' '),
    )
  })
  REACHING.forEach(({name, pattern, subject, buried, warned}) => {
    it(name, function() {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xslint-'))
      fs.copyFileSync(CLEAN, path.join(dir, 'kept.xsl'))
      if (buried) {
        fs.mkdirSync(path.join(dir, 'shut'))
        fs.copyFileSync(CLEAN, path.join(dir, 'shut', 'buried.xsl'))
      }
      const cfg = path.join(dir, '.xslint.yml')
      fs.writeFileSync(cfg, `exclude:\n  - "${pattern}"\n`)
      let read = dir
      if (subject === 'file') {
        read = path.join(dir, 'kept.xsl')
      }
      const streams = xslintStreams(['--preset', 'all', read, `--config=${cfg}`])
      fs.rmSync(dir, {recursive: true, force: true})
      assert.equal(
        streams.stderr.includes(
          `Exclusion '${pattern}' in configuration excluded nothing`,
        ),
        warned,
        [
          'an exclusion that met neither the walk nor the filter goes',
          'unnamed, or one that met either is named anyway, so a glob',
          'gone stale reads as a run honouring it (#951)',
        ].join(' '),
      )
    })
  })
  PUBLISHED.forEach(([read, warned, what]) => {
    it(`should judge a public glob nothing answers to over ${what}`, function() {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xslint-'))
      fs.copyFileSync(
        'test/resources/presets/a-short-name-beside-dead-code.xsl',
        path.join(dir, 'kept.xsl'),
      )
      fs.copyFileSync(
        'test/resources/presets/hooks.xsl', path.join(dir, 'hooks.xsl'),
      )
      fs.copyFileSync(
        'test/resources/presets/publicized.yml', path.join(dir, '.xslint.yml'),
      )
      assert.equal(
        xslintStreams(
          [path.join(dir, read), `--config=${path.join(dir, '.xslint.yml')}`],
        ).stderr.includes(
          [
            `Public name 'forgotten' in configuration matched no template,`,
            'function or global variable the run reads',
          ].join(' '),
        ),
        warned,
        [
          `the run over ${what} named a public glob it had no cause to, or`,
          'left one unnamed, so a mistyped glob exempts nothing without a word',
        ].join(' '),
      )
    })
  })
  it('should warn about an entry flag that matches no stylesheet', function() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xslint-'))
    fs.copyFileSync(CLEAN, path.join(dir, 'main.xsl'))
    const streams = xslintStreams(['--entry', 'nothere/typo-9k.xsl', dir])
    fs.rmSync(dir, {recursive: true, force: true})
    assert.ok(
      streams.stderr.includes(
        `Entry 'nothere/typo-9k.xsl' matched no stylesheet the run reads`,
      ),
      [
        'an entry the flag names that no stylesheet matches goes unnamed, so',
        'a typo turns the entry points off and every folded error comes back',
        'without a word (#1157)',
      ].join(' '),
    )
  })
  it('should never open a directory the project ignores', function() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xslint-'))
    const shut = path.join(dir, 'shut')
    fs.mkdirSync(shut)
    fs.copyFileSync(CLEAN, path.join(shut, 'buried.xsl'))
    fs.copyFileSync(CLEAN, path.join(dir, 'kept.xsl'))
    fs.writeFileSync(path.join(dir, '.gitignore'), 'shut/\n')
    fs.chmodSync(shut, 0o000)
    let opens = true
    try {
      fs.readdirSync(shut)
    } catch {
      opens = false
    }
    if (opens) {
      fs.chmodSync(shut, 0o755)
      fs.rmSync(dir, {recursive: true, force: true})
      this.skip()
    }
    const streams = xslintStreams(['--preset', 'all', dir])
    fs.chmodSync(shut, 0o755)
    fs.rmSync(dir, {recursive: true, force: true})
    assert.ok(
      streams.stderr.includes('Processed files: 1'),
      [
        'the run opened a directory the project itself does not track, which',
        'is what reported a checkout of 123 stylesheets as 5031: this one',
        'cannot be read at all, so reaching it is the failure (#929)',
      ].join(' '),
    )
  })
  it('should leave out a stylesheet the project ignores by name', function() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xslint-'))
    fs.copyFileSync(CLEAN, path.join(dir, 'kept.xsl'))
    fs.copyFileSync(CLEAN, path.join(dir, 'sheet.gen.xsl'))
    fs.writeFileSync(path.join(dir, '.gitignore'), '*.gen.xsl\n')
    const streams = xslintStreams(['--preset', 'all', dir])
    fs.rmSync(dir, {recursive: true, force: true})
    assert.ok(
      streams.stderr.includes('Processed files: 1'),
      [
        'a stylesheet the project ignores by name stands under no ignored',
        'directory, so nothing the walk leaves unopened answers for it and',
        'the run reports a generated file as source (#929)',
      ].join(' '),
    )
  })
  it('should read a directory named outright though the project ignores it',
    function() {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xslint-'))
      const shut = path.join(dir, 'shut')
      fs.mkdirSync(shut)
      fs.copyFileSync(CLEAN, path.join(shut, 'buried.xsl'))
      fs.writeFileSync(path.join(dir, '.gitignore'), 'shut/\n')
      const made = repository(dir, ['.gitignore'])
      let streams = {stderr: ''}
      if (made) {
        streams = xslintStreams(['--preset', 'all', shut])
      }
      fs.rmSync(dir, {recursive: true, force: true})
      if (!made) {
        this.skip()
      }
      assert.ok(
        streams.stderr.includes('Processed files: 1'),
        [
          'a path named on the command line is what the run was asked for,',
          'so reading the ignore files above it into a refusal answers a',
          'question nobody put (#929)',
        ].join(' '),
      )
    })
  it('should read a stylesheet the index holds though a rule names it',
    function() {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xslint-'))
      fs.mkdirSync(path.join(dir, 'reports'))
      fs.copyFileSync(CLEAN, path.join(dir, 'kept.xsl'))
      fs.copyFileSync(CLEAN, path.join(dir, 'reports', 'tracked.xsl'))
      fs.copyFileSync(CLEAN, path.join(dir, 'reports', 'stray.xsl'))
      fs.writeFileSync(path.join(dir, '.gitignore'), 'reports/\n')
      const made = repository(dir, ['reports/tracked.xsl'])
      let streams = {stderr: ''}
      if (made) {
        streams = xslintStreams(['--preset', 'all', dir])
      }
      fs.rmSync(dir, {recursive: true, force: true})
      if (!made) {
        this.skip()
      }
      assert.ok(
        streams.stderr.includes('Processed files: 2'),
        [
          'git keeps a stylesheet its index holds whatever a rule says of it,',
          'and this repository tracks two under a `reports/` line: reading',
          'the rules alone reported 159 files where 161 stand (#929)',
        ].join(' '),
      )
    })
  it('should read what a repository met on the way down tracks itself',
    function() {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xslint-'))
      const proj = path.join(dir, 'proj')
      fs.mkdirSync(path.join(proj, 'reports'), {recursive: true})
      fs.copyFileSync(CLEAN, path.join(proj, 'reports', 'tracked.xsl'))
      fs.copyFileSync(CLEAN, path.join(proj, 'reports', 'stray.xsl'))
      fs.writeFileSync(path.join(proj, '.gitignore'), 'reports/\n')
      const made = repository(proj, ['reports/tracked.xsl'])
      let streams = {stderr: ''}
      if (made) {
        streams = xslintStreams(['--preset', 'all', dir])
      }
      fs.rmSync(dir, {recursive: true, force: true})
      if (!made) {
        this.skip()
      }
      assert.ok(
        streams.stderr.includes('Processed files: 1'),
        [
          'a repository standing below the directory a walk starts at answers',
          'for its own subtree, so reading its rules without its index drops',
          'the stylesheet it tracks and reports nothing at all (#929)',
        ].join(' '),
      )
    })
  it('should apply max-warnings from the config file', function() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xslint-'))
    const cfg = path.join(dir, '.xslint.yml')
    fs.writeFileSync(cfg, 'max-warnings: 0\n')
    const status = xslintStatus([
      '--preset', 'all',
      'test/resources/stylesheets/xsl-with-some-violations.xsl',
      `--config=${cfg}`,
    ])
    fs.rmSync(dir, {recursive: true, force: true})
    assert.equal(status, 1)
  })
  it('should let a command-line max-warnings override the config', function() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xslint-'))
    const cfg = path.join(dir, '.xslint.yml')
    fs.writeFileSync(cfg, 'max-warnings: 0\n')
    const status = xslintStatus([
      '--preset', 'all',
      'test/resources/stylesheets/xsl-with-some-violations.xsl',
      `--config=${cfg}`,
      '--max-warnings=100',
    ])
    fs.rmSync(dir, {recursive: true, force: true})
    assert.equal(status, 0)
  })
  it('should pass a tree against the baseline it wrote', function() {
    const {dir, file} = baselined(['.'])
    const status = xslintStatus([
      '--preset', 'all', '--baseline', file, '--max-warnings=0', dir,
    ])
    fs.rmSync(dir, {recursive: true, force: true})
    assert.equal(
      status, 0,
      'failed a tree on the defects its own baseline recorded',
    )
  })
  it('should annotate the entry a fixed defect left stale', function() {
    const {dir, file} = baselined(['.'])
    fs.copyFileSync(
      'test/resources/baseline/repaired.xsl', path.join(dir, 'a.xsl'),
    )
    const streams = xslintStreams([
      '--preset', 'all', '--baseline', file, '--format', 'github', dir,
    ])
    fs.rmSync(dir, {recursive: true, force: true})
    assert.match(
      streams.stdout,
      new RegExp([
        '^::error file=[^,]*baseline\\.json,line=5,col=5,',
        'title=starts-with-double-slash::Baseline entry a\\.xsl records 1 ',
        'starts-with-double-slash defects, the run draws 0;',
      ].join(''), 'm'),
      'did not annotate the baseline entry no defect matches any more',
    )
  })
  it('should describe the rule a stale entry names by its check', function() {
    const {dir, file} = baselined(['.'])
    fs.copyFileSync(
      'test/resources/baseline/repaired.xsl', path.join(dir, 'a.xsl'),
    )
    const streams = xslintStreams([
      '--preset', 'all', '--config=test/resources/baseline/graded.yml',
      '--baseline', file, '--format', 'sarif', dir,
    ])
    fs.rmSync(dir, {recursive: true, force: true})
    assert.deepStrictEqual(
      JSON.parse(streams.stdout).runs[0].tool.driver.rules,
      [{
        id: 'starts-with-double-slash',
        shortDescription: {
          text: kinds.format['starts-with-double-slash'].message,
        },
        defaultConfiguration: {level: 'warning'},
      }],
      'did not describe the rule by its check and the grade the run gives it',
    )
  })
  it('should read the baseline the config file names', function() {
    const {dir} = baselined(['.'])
    const cfg = path.join(dir, '.xslint.yml')
    fs.writeFileSync(cfg, 'baseline: baseline.json\n')
    const status = xslintStatus([
      '--preset', 'all', `--config=${cfg}`, '--max-warnings=0', dir,
    ])
    fs.rmSync(dir, {recursive: true, force: true})
    assert.equal(
      status, 0,
      'did not compare the run against the baseline its config file names',
    )
  })
  it('should pass a fix dry run against its own baseline', function() {
    const {dir, file} = baselined(['.'])
    const status = xslintStatus([
      '--preset', 'all', '--baseline', file, '--fix-dry-run',
      '--fix-suggestions', dir,
    ])
    fs.rmSync(dir, {recursive: true, force: true})
    assert.equal(
      status, 0,
      'called stale the entries of defects a dry run only said it would fix',
    )
  })
  it('should refuse to write a baseline while fixing', function() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xslint-'))
    fs.copyFileSync(
      'test/resources/baseline/recorded.xsl', path.join(dir, 'a.xsl'),
    )
    const status = xslintStatus([
      '--preset', 'all', '--fix', '--baseline-write',
      path.join(dir, 'baseline.json'), dir,
    ])
    fs.rmSync(dir, {recursive: true, force: true})
    assert.equal(
      status, 1,
      'recorded a baseline against text a fix in the same run rewrote',
    )
  })
  it('should fix nothing when its baseline file is missing', function() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xslint-'))
    const sheet = path.join(dir, 'a.xsl')
    fs.copyFileSync('test/resources/baseline/recorded.xsl', sheet)
    xslintStatus([
      '--preset', 'all', '--fix', '--fix-suggestions', '--baseline',
      path.join(dir, 'missing.json'), dir,
    ])
    const content = fs.readFileSync(sheet, 'utf-8')
    fs.rmSync(dir, {recursive: true, force: true})
    assert.equal(
      content, fs.readFileSync('test/resources/baseline/recorded.xsl', 'utf-8'),
      'rewrote a sheet before finding the baseline it was told to read missing',
    )
  })
  it('should keep what a rewrite over one directory did not read', function() {
    const {dir, file} = baselined(['one', 'two'])
    xslintStatus([
      '--preset', 'all', '--baseline-write', file, path.join(dir, 'one'),
    ])
    const status = xslintStatus([
      '--preset', 'all', '--baseline', file, '--max-warnings=0', dir,
    ])
    fs.rmSync(dir, {recursive: true, force: true})
    assert.equal(
      status, 0,
      'dropped the entries of a directory a rewrite of the baseline never read',
    )
  })
  it('should pass a repaired tree once its baseline is pruned', function() {
    const {dir, file} = baselined(['.'])
    fs.copyFileSync(
      'test/resources/baseline/repaired.xsl', path.join(dir, 'a.xsl'),
    )
    xslintStatus(['--preset', 'all', '--baseline', file, '--baseline-prune', dir])
    const status = xslintStatus([
      '--preset', 'all', '--baseline', file, '--max-warnings=0', dir,
    ])
    fs.rmSync(dir, {recursive: true, force: true})
    assert.equal(
      status, 0,
      'kept failing on a stale entry the prune was asked to drop',
    )
  })
  it('should keep failing a new defect after the baseline is pruned', function() {
    const {dir, file} = baselined(['.'])
    fs.writeFileSync(
      path.join(dir, 'a.xsl'),
      fs.readFileSync('test/resources/baseline/grown.xsl', 'utf-8')
        .replace('match="//title"', 'match="title"'),
    )
    xslintStatus(['--preset', 'all', '--baseline', file, '--baseline-prune', dir])
    const status = xslintStatus([
      '--preset', 'all', '--baseline', file, '--max-warnings=0', dir,
    ])
    fs.rmSync(dir, {recursive: true, force: true})
    assert.equal(
      status, 1,
      'passed a new defect a prune of the baseline recorded as old',
    )
  })
  it('should refuse to prune without a baseline', function() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xslint-'))
    fs.copyFileSync(
      'test/resources/baseline/recorded.xsl', path.join(dir, 'a.xsl'),
    )
    const streams = xslintStreams(['--preset', 'all', '--baseline-prune', dir])
    fs.rmSync(dir, {recursive: true, force: true})
    assert.ok(
      streams.stderr.includes('--baseline-prune rewrites the file'),
      'pruned without a baseline file to rewrite',
    )
  })
  it('should refuse to prune a baseline while fixing', function() {
    const {dir, file} = baselined(['.'])
    xslintStatus([
      '--preset', 'all', '--baseline', file, '--baseline-prune',
      '--fix-suggestions', dir,
    ])
    const content = fs.readFileSync(path.join(dir, 'a.xsl'), 'utf-8')
    fs.rmSync(dir, {recursive: true, force: true})
    assert.equal(
      content, fs.readFileSync('test/resources/baseline/recorded.xsl', 'utf-8'),
      'fixed a sheet in the run that pruned the baseline against its old text',
    )
  })
  REWRITES.forEach((row) => {
    it(`should drop the entries of a deleted sheet on a ${row.name}`, function() {
      const {dir, file} = baselined(['one', 'two'])
      fs.rmSync(path.join(dir, 'two'), {recursive: true, force: true})
      xslintStatus(
        ['--preset', 'all'].concat(row.flags(file), [path.join(dir, 'one')]),
      )
      const written = Object.keys(JSON.parse(fs.readFileSync(file, 'utf-8')))
      fs.rmSync(dir, {recursive: true, force: true})
      assert.deepStrictEqual(
        written, ['one/a.xsl'],
        'kept the entries of a sheet deleted since the baseline was written',
      )
    })
    it(`should drop the entries of a check xslint lacks on a ${row.name}`, function() {
      const {dir, file} = baselined(['.'])
      const held = JSON.parse(fs.readFileSync(file, 'utf-8'))
      held['a.xsl']['retired-check'] = held['a.xsl']['short-names']
      fs.writeFileSync(file, JSON.stringify(held))
      xslintStatus(['--preset', 'all'].concat(row.flags(file), [dir]))
      const written = JSON.parse(fs.readFileSync(file, 'utf-8'))
      fs.rmSync(dir, {recursive: true, force: true})
      assert.ok(
        !Object.hasOwn(written['a.xsl'], 'retired-check'),
        'kept the entries of a check no catalog names any more',
      )
    })
  })
  REWRITES.concat([{name: 'gate', flags: (file) => ['--baseline', file]}])
    .forEach((row) => {
      it(`should refuse a baseline of line hashes on a ${row.name}`, function() {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xslint-'))
        fs.copyFileSync(
          'test/resources/baseline/recorded.xsl', path.join(dir, 'a.xsl'),
        )
        const file = path.join(dir, 'baseline.json')
        fs.copyFileSync('test/resources/baseline/hashed.json', file)
        const streams = xslintStreams(
          ['--preset', 'all'].concat(row.flags(file), [dir]),
        )
        fs.rmSync(dir, {recursive: true, force: true})
        assert.ok(
          streams.stderr.includes('holds line hashes where counts stand'),
          'read a baseline of line hashes as if it held counts',
        )
      })
    })
  it('should pass a fix that leaves only the recorded defects', function() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xslint-'))
    fs.copyFileSync(
      'test/resources/fix/double-slash-opening-a-branch.xsl',
      path.join(dir, 'a.xsl'),
    )
    const file = path.join(dir, 'baseline.json')
    fs.copyFileSync('test/resources/baseline/branched.json', file)
    const status = xslintStatus([
      '--only', 'starts-with-double-slash', '--baseline', file, '--fix',
      '--max-warnings=0', dir,
    ])
    fs.rmSync(dir, {recursive: true, force: true})
    assert.equal(
      status, 0,
      'reported as new a recorded defect the fix left in place',
    )
  })
  it('should record every check a run draws in the baseline', function() {
    const {dir, file} = baselined(['.'])
    let written = {}
    if (fs.existsSync(file)) {
      written = JSON.parse(fs.readFileSync(file, 'utf-8'))
    }
    fs.rmSync(dir, {recursive: true, force: true})
    assert.deepStrictEqual(
      Object.keys(written['a.xsl'] ?? {}),
      [
        'setting-value-of-variable-incorrectly', 'short-names',
        'starts-with-double-slash', 'unused-named-template',
      ],
      'did not record the checks the run drew against the sheet',
    )
  })
  it('should disable a family of rules by glob in the config', function() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xslint-'))
    const cfg = path.join(dir, '.xslint.yml')
    fs.writeFileSync(cfg, 'rules:\n  "unused-*": off\n')
    const streams = xslintStreams([
      '--preset', 'all',
      'test/resources/stylesheets/xsl-with-some-violations.xsl',
      `--config=${cfg}`,
    ])
    fs.rmSync(dir, {recursive: true, force: true})
    assert.ok(!streams.stdout.includes('unused-named-template'))
  })
  it('should warn about an unknown key in the config', function() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xslint-'))
    const cfg = path.join(dir, '.xslint.yml')
    fs.writeFileSync(cfg, 'excludes:\n  - "x"\n')
    const streams = xslintStreams([
      '--preset', 'all',
      'test/resources/stylesheets/xsl-with-some-violations.xsl',
      `--config=${cfg}`,
    ])
    fs.rmSync(dir, {recursive: true, force: true})
    assert.ok(streams.stderr.includes('Unknown key \'excludes\''))
  })
  it('should warn about an unknown rule in the config', function() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xslint-'))
    const cfg = path.join(dir, '.xslint.yml')
    fs.writeFileSync(cfg, 'rules:\n  no-such-rule: error\n')
    const streams = xslintStreams([
      '--preset', 'all',
      'test/resources/stylesheets/xsl-with-some-violations.xsl',
      `--config=${cfg}`,
    ])
    fs.rmSync(dir, {recursive: true, force: true})
    assert.ok(streams.stderr.includes(
      'Rule \'no-such-rule\' in configuration does not exist',
    ))
  })
  it('should keep stdout clean when it fails to read the config', function() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xslint-'))
    const streams = xslintStreams([
      '--preset', 'all',
      'test/resources/stylesheets/xsl-with-no-violations.xsl',
      `--config=${dir}`,
    ])
    fs.rmSync(dir, {recursive: true, force: true})
    assert.equal(streams.stdout, '')
  })
  it('should read the log level from the config file', function() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xslint-'))
    const cfg = path.join(dir, '.xslint.yml')
    fs.writeFileSync(cfg, 'log-level: debug\n')
    const streams = xslintStreams([
      '--preset', 'all',
      'test/resources/stylesheets/xsl-with-some-violations.xsl',
      `--config=${cfg}`,
    ])
    fs.rmSync(dir, {recursive: true, force: true})
    assert.ok(streams.stderr.includes('Log level set to \'debug\''))
  })
  it('should read quiet from the config file', function() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xslint-'))
    const cfg = path.join(dir, '.xslint.yml')
    fs.writeFileSync(cfg, 'quiet: true\n')
    const streams = xslintStreams([
      '--preset', 'all',
      'test/resources/stylesheets/xsl-with-some-violations.xsl',
      `--config=${cfg}`,
    ])
    fs.rmSync(dir, {recursive: true, force: true})
    assert.ok(!streams.stderr.includes('Processed files'))
  })
  it('should reject the retired --stable', function() {
    assert.ok(
      xslintStreams([
        '--preset', 'all',
        'test/resources/stylesheets/xsl-with-some-violations.xsl',
        '--stable',
      ]).stderr.includes('unknown option \'--stable\''),
      'a retired tier cannot pass for a flag the run still reads',
    )
  })
  it('should warn about the retired stable key in the config', function() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xslint-'))
    const cfg = path.join(dir, '.xslint.yml')
    fs.writeFileSync(cfg, 'stable: true\n')
    const streams = xslintStreams([
      '--preset', 'all',
      'test/resources/stylesheets/xsl-with-some-violations.xsl',
      `--config=${cfg}`,
    ])
    fs.rmSync(dir, {recursive: true, force: true})
    assert.ok(
      streams.stderr.includes('Unknown key \'stable\''),
      'a retired key cannot be read in silence as though it still gated',
    )
  })
  it('should suppress a defect with an inline disable-next-line', function() {
    const streams = xslintStreams(['--preset', 'all', 'test/resources/directives/used.xsl'])
    assert.ok(!streams.stdout.includes('short-names'))
  })
  it('should leave other defects when a disable-next-line is targeted', function() {
    const streams = xslintStreams(['--preset', 'all', 'test/resources/directives/targeted.xsl'])
    assert.ok(streams.stdout.includes('not-using-output'))
  })
  it('should suppress a defect standing in a wrapped attribute value', function() {
    const streams = xslintStreams(['--preset', 'all', 'test/resources/directives/wrapped.xsl'])
    assert.ok(!streams.stdout.includes('using-namespace-axis'))
  })
  it('should not call the directive over a wrapped value unused', function() {
    const streams = xslintStreams(['--preset', 'all', 'test/resources/directives/wrapped.xsl'])
    assert.ok(!streams.stderr.includes('Unused xslint-disable'))
  })
  it('should suppress a defect in a value whose start tag wraps too', function() {
    const streams = xslintStreams(['--preset', 'all', 'test/resources/directives/wrapped-tag.xsl'])
    assert.ok(!streams.stdout.includes('using-namespace-axis'))
  })
  it('should not call the directive over a wrapped tag unused', function() {
    const streams = xslintStreams(['--preset', 'all', 'test/resources/directives/wrapped-tag.xsl'])
    assert.ok(!streams.stderr.includes('Unused xslint-disable'))
  })
  it('should suppress across the file with an inline disable-file', function() {
    const streams = xslintStreams(['--preset', 'all', 'test/resources/directives/disable-file.xsl'])
    assert.ok(!streams.stdout.includes('short-names'))
  })
  it('should warn about an unknown rule in a disable directive', function() {
    const streams = xslintStreams(
      ['--preset', 'all', 'test/resources/directives/unknown-rule.xsl'],
    )
    assert.ok(streams.stderr.includes('Rule \'bogus-rule\' in an xslint-disable'))
  })
  it('should warn about an unused inline directive', function() {
    const streams = xslintStreams(['--preset', 'all', 'test/resources/directives/unused.xsl'])
    assert.ok(streams.stderr.includes('Unused xslint-disable directive'))
  })
  it('should not warn when an inline directive is used', function() {
    const streams = xslintStreams(['--preset', 'all', 'test/resources/directives/used.xsl'])
    assert.ok(!streams.stderr.includes('Unused xslint-disable directive'))
  })
  it('should print defects as a JSON array with --format json', function() {
    const streams = xslintStreams([
      '--preset', 'all',
      'test/resources/stylesheets/xsl-with-some-violations.xsl',
      '--format=json',
    ])
    assert.ok(
      JSON.parse(streams.stdout).some((defect) => defect.rule === 'short-names'),
    )
  })
  it('should print a SARIF 2.1.0 log with --format sarif', function() {
    const streams = xslintStreams([
      '--preset', 'all',
      'test/resources/stylesheets/xsl-with-some-violations.xsl',
      '--format=sarif',
    ])
    assert.equal(JSON.parse(streams.stdout).version, '2.1.0')
  })
  it('should print GitHub workflow commands with --format github', function() {
    const streams = xslintStreams([
      '--preset', 'all',
      'test/resources/stylesheets/xsl-with-some-violations.xsl',
      '--format=github',
    ])
    assert.ok(/::(warning|error) file=/.test(streams.stdout))
  })
  FORGES.forEach((row) => {
    it(`should print a ${row.format} report with --format ${row.format}`,
      function() {
        assert.ok(
          row.drawn(xslintStreams([
            '--preset', 'all',
            'test/resources/stylesheets/xsl-with-some-violations.xsl',
            `--format=${row.format}`,
          ]).stdout),
          `printed no ${row.format} report of the defects the run drew`,
        )
      })
  })
  PIPES.forEach((row) => {
    it(row.name, async function() {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xslint-'))
      const sheet = fs.readFileSync(
        path.resolve('test/resources/scaling/stylesheet.xsl'), 'utf-8',
      )
      for (let at = 0; at < row.piped; at++) {
        fs.writeFileSync(
          path.join(dir, `sheet-${at}.xsl`),
          sheet
            .replaceAll('PREVIOUS', String(at - 1))
            .replaceAll('SEED', String(at)),
        )
      }
      const said = await xslintUnread(['--preset', 'all', dir, '--max-warnings=0'], 250)
      fs.rmSync(dir, {recursive: true, force: true})
      assert.equal(
        said.report.split('\n').filter((line) => line !== '').length,
        Number(said.log.match(/Defects found: (\d+)/)[1]),
        'a report cannot lose the lines the run counted, whoever is reading',
      )
    })
  })
  it('should reject an unknown --format value', function() {
    const status = xslintStatus([
      '--preset', 'all',
      'test/resources/stylesheets/xsl-with-some-violations.xsl',
      '--format=bogus',
    ])
    assert.notEqual(status, 0)
  })
})
