/*
 * SPDX-FileCopyrightText: Copyright (c) 2025-2026 Max Trunnikov
 * SPDX-License-Identifier: MIT
 */

const {
  absentOf, graphOf, importsOf, superseded,
} = require('../src/import-graph')
const {subsetsOf, xml} = require('../src/helpers')
const fs = require('fs')
const path = require('path')
const assert = require('assert')

/**
 * A corpus entry reading a committed fixture, placed at the path given.
 * @param {string} fixture - Basename of the fixture under `import-graph`
 * @param {Array.<string>} parts - Segments of the path it stands at
 * @return {{file: string, content: string, xsl: Document}} - The entry
 */
const placed = function(fixture, parts) {
  const content = fs.readFileSync(
    path.resolve(__dirname, 'resources', 'import-graph', fixture), 'utf-8',
  )
  return {
    file: path.join(...parts),
    content: content,
    xsl: xml.parsedFromString(content),
  }
}

/**
 * Where the module a `plugin:org.lagrange:xsl/topic.xsl` names is placed, and
 * whether the importer's href is to reach it there.
 * @type {Array.<{title: string, parts: Array.<string>, reached: boolean}>}
 */
const PLACES = [
  {
    title: 'the module under the plugin of that id',
    parts: ['ot', 'plugins', 'org.lagrange', 'xsl', 'topic.xsl'],
    reached: true,
  },
  {
    title: 'a plugin of that id standing first in the path',
    parts: ['org.lagrange', 'xsl', 'topic.xsl'],
    reached: true,
  },
  {
    title: 'a directory only ending in the id',
    parts: ['ot', 'plugins', 'xorg.lagrange', 'xsl', 'topic.xsl'],
    reached: false,
  },
  {
    title: 'the template DITA-OT generates the module from',
    parts: ['ot', 'plugins', 'org.lagrange', 'xsl', 'topic_template.xsl'],
    reached: true,
  },
  {
    title: 'a template of another module',
    parts: ['ot', 'plugins', 'org.lagrange', 'xsl', 'topical_template.xsl'],
    reached: false,
  },
]

/**
 * Where a module and its `_template` twin stand beside a stylesheet holding a
 * `plugin:org.lagrange:` href, and the templates a build is to run another
 * module in place of.
 * @type {Array.<{title: string, parts: Array.<Array.<string>>,
 *  spent: Array.<string>}>}
 */
const TWINS = [
  {
    title: 'a template beside the module generated from it in a plugin',
    parts: [
      ['ot', 'plugins', 'org.lagrange', 'xsl', 'topic_template.xsl'],
      ['ot', 'plugins', 'org.lagrange', 'xsl', 'topic.xsl'],
    ],
    spent: [path.join('ot', 'plugins', 'org.lagrange', 'xsl', 'topic_template.xsl')],
  },
  {
    title: 'a template no module was generated from',
    parts: [['ot', 'plugins', 'org.lagrange', 'xsl', 'topic_template.xsl']],
    spent: [],
  },
  {
    title: 'a template beside its twin outside every plugin',
    parts: [
      ['site', 'xsl', 'topic_template.xsl'],
      ['site', 'xsl', 'topic.xsl'],
    ],
    spent: [],
  },
]

/**
 * Stylesheets beside `hrefs/modules/present.xsl`, each with the hrefs it
 * writes that `absentOf` must find no file behind, sorted, and why a miss
 * matters.
 * @type {Array.<{name: string, file: string, absent: Array.<string>,
 *  why: string}>}
 */
const ABSENT = [
  {
    name: 'names the relative hrefs that stand for no file beside the stylesheet',
    file: 'importing.xsl',
    absent: ['lost-w4.xsl', 'modules', 'modules/vanished-7q.xsl'],
    why: [
      'cannot tell the relative hrefs naming no file from the ones naming',
      'a file, a URL, an absolute path, a plugin, a fragment or a',
      'backslashed path, which a catalog or a processor may resolve',
      'elsewhere (#209)',
    ].join(' '),
  },
  {
    name: 'names the href a shadow quotes where no file stands behind it',
    file: 'shadowed.xsl',
    absent: ['gone-m3.xsl'],
    why: [
      'cannot read a braced literal in a _href as the href it quotes,',
      'so the module it names goes unreported or its braces are (#209)',
    ].join(' '),
  },
  {
    name: 'names the hrefs a character reference spells as they parse',
    file: 'referenced.xsl',
    absent: [
      'amp&r-z1.xsl', 'gone.xsl', 'lapsed-t8.xsl', 'modules/faded-v2.xsl',
    ],
    why: [
      'cannot read an href spelled with a character reference as the value',
      'it parses to, so a missing module goes unreported, a present one is',
      'reported, or a fragment is looked up on disk (#1545)',
    ].join(' '),
  },
  {
    name: 'names no href an entity spells where its module stands on disk',
    file: 'entitled.xsl',
    absent: [],
    why: [
      'named an href spelled with an entity the raw text cannot place, which',
      'no import parses to, so a present module reads as a missing one (#1545)',
    ].join(' '),
  },
  {
    name: 'names the hrefs a declared entity spells as they expand',
    file: 'declared.xsl',
    absent: [
      'faded-q1.xsl', 'modules/ebbed-p5.xsl', 'modules/waned-j4.xsl',
      'remote-h6.xsl',
    ],
    why: [
      'cannot read an href spelled with an entity the internal subset or a',
      'file it brings declares as the value it expands to, so a missing',
      'module goes unreported (#1554)',
    ].join(' '),
  },
  {
    name: 'names no href whose entities would outgrow the cap',
    file: 'swollen.xsl',
    absent: [],
    why: [
      'expanded an href past the cap a declared entity may grow a value by,',
      'which lets one stylesheet exhaust the run (#1044, #1554)',
    ].join(' '),
  },
  {
    name: 'names no href past what the entities of one document may add',
    file: 'flooded.xsl',
    absent: [`${'lol'.repeat(10 ** 4)}-z9.xsl`, 'lol'.repeat(2 * 10 ** 4)],
    why: [
      'held the hrefs of one stylesheet to other than what its entities may',
      'add to the whole document, so a file of hrefs each under the cap',
      'exhausts the run or a missing module within it goes unread (#1044,',
      '#1554)',
    ].join(' '),
  },
]

describe('import-graph', function() {
  it('resolves an absolute href from the filesystem root', function() {
    const root = path.resolve(path.sep, 'repo')
    const library = path.join(root, 'lib', 'common.xsl')
    const content = placed('absolute-importer.xsl', [root, 'main.xsl']).content
      .replace('LIBRARY', library.split(path.sep).join('/'))
    assert.deepEqual(
      graphOf([
        {file: path.join(root, 'main.xsl'), content, xsl: xml.parsedFromString(content)},
        {...placed('plugin-module.xsl', [library])},
      ]).map((edge) => edge.to),
      [library],
      'an absolute href did not reach the library at its own path',
    )
  })
  PLACES.forEach(function({title, parts, reached}) {
    it(`resolves a plugin href to ${title} only where it is meant to`, function() {
      assert.equal(
        graphOf([
          placed(
            'plugin-importer.xsl',
            ['ot', 'plugins', 'org.fermat', 'xsl', 'main.xsl'],
          ),
          placed('plugin-module.xsl', parts),
        ]).some((edge) => edge.to === path.join(...parts)),
        reached,
        `a plugin href did not answer ${reached} for ${title}`,
      )
    })
  })
  it('resolves a plugin href to the module before its template', function() {
    assert.deepEqual(
      graphOf([
        placed(
          'plugin-importer.xsl',
          ['ot', 'plugins', 'org.fermat', 'xsl', 'main.xsl'],
        ),
        placed(
          'plugin-module.xsl',
          ['ot', 'plugins', 'org.lagrange', 'xsl', 'topic_template.xsl'],
        ),
        placed(
          'plugin-module.xsl',
          ['ot', 'plugins', 'org.lagrange', 'xsl', 'topic.xsl'],
        ),
      ]).map((edge) => edge.to),
      [path.join('ot', 'plugins', 'org.lagrange', 'xsl', 'topic.xsl')],
      'a plugin href did not reach the module it names over its template',
    )
  })
  TWINS.forEach(function({title, parts, spent}) {
    it(`supersedes ${title} only where a build generates it`, function() {
      const corpus = [
        placed(
          'plugin-importer.xsl',
          ['ot', 'plugins', 'org.fermat', 'xsl', 'main.xsl'],
        ),
      ].concat(parts.map((one) => placed('plugin-module.xsl', one)))
      assert.deepEqual(
        Array.from(superseded(corpus, importsOf(corpus))),
        spent,
        `the templates superseded did not come to ${spent} for ${title}`,
      )
    })
  })
  ABSENT.forEach(({name, file, absent, why}) => {
    it(name, function() {
      const where = path.resolve(__dirname, 'resources', 'hrefs', file)
      const content = fs.readFileSync(where, 'utf-8')
      assert.deepEqual(
        [...absentOf(where, content, subsetsOf(where, content))].sort(),
        absent,
        why,
      )
    })
  })
})
