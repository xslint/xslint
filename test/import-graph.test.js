/*
 * SPDX-FileCopyrightText: Copyright (c) 2025-2026 Max Trunnikov
 * SPDX-License-Identifier: MIT
 */

const {graphOf, importsOf, superseded} = require('../src/import-graph')
const {xml} = require('../src/helpers')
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
  it('resolves a file URI href to the path it names', function() {
    const root = path.resolve(path.sep, 'repo')
    const library = path.join(root, 'lib', 'common.xsl')
    const content = placed('absolute-importer.xsl', [root, 'main.xsl']).content
      .replace('LIBRARY', `file://${library.split(path.sep).join('/')}`)
    assert.deepEqual(
      graphOf([
        {file: path.join(root, 'main.xsl'), content, xsl: xml.parsedFromString(content)},
        {...placed('plugin-module.xsl', [library])},
      ]).map((edge) => edge.to),
      [library],
      'a file URI href did not reach the library at its own path',
    )
  })
  it('keeps a file URI href it cannot convert to a path', function() {
    const root = path.resolve(path.sep, 'repo')
    const content = placed('absolute-importer.xsl', [root, 'main.xsl']).content
      .replace('LIBRARY', 'file://remote.example/lib/common.xsl')
    assert.doesNotThrow(
      () => graphOf([
        {file: path.join(root, 'main.xsl'), content, xsl: xml.parsedFromString(content)},
      ]),
      'a file URI href with a foreign host was not tolerated',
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
})
