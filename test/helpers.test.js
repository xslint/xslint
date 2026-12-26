/*
 * SPDX-FileCopyrightText: Copyright (c) 2025-2026 Max Trunnikov
 * SPDX-License-Identifier: MIT
 */

const {absentOf, subsetsOf, xml, yaml} = require('../src/helpers')
const assert = require('assert')
const fs = require('fs')
const path = require('path')
const os = require('os')

/**
 * Sources `xml.parsedFromString` refuses. Each is a well-formedness error that
 * `@xmldom/xmldom` does not throw on — it grades the first a `warning` and says
 * nothing at all about the second — and repairs, so parsing either one would
 * hand every stage downstream a document the parser invented (#574).
 * @type {Array.<{name: string, content: string}>}
 */
const REFUSED = [
  {
    name: 'refuses an attribute value the parser only warns about',
    content: '<a b=c></a>',
  },
  {
    name: 'refuses an ampersand in text that opens no reference',
    content: '<a>Tom & Jerry</a>',
  },
  {
    name: 'refuses a section close in text that closes no section',
    content: '<a>Tom ]]> Jerry</a>',
  },
]

/**
 * Stylesheets whose entities name one another, each paired with the `select`
 * its one `xsl:value-of` reads once every reference is resolved, again until
 * nothing is left to expand. A name reaching itself stays the reference it
 * is, and so does one outgrowing the cap: of ten laughs, `lol5` is the first
 * past it, so `lol9` holds ten thousand references to it (#1044).
 * @type {Array.<{name: string, file: string, select: string}>}
 */
const NESTED = [
  {
    name: 'resolves an inline entity naming another that names a third',
    file: 'nested-inline.xsl',
    select: 'count(//alpha | //beta)',
  },
  {
    name: 'resolves an entity naming another behind a parameter entity',
    file: 'nested-behind-a-parameter-entity.xsl',
    select: 'generate-id((ancestor::section)[last()])',
  },
  {
    name: 'leaves a reference standing where two entities name each other',
    file: 'cyclic.xsl',
    select: 'count(&pong;)',
  },
  {
    name: 'leaves a reference standing where an entity names itself',
    file: 'self-reaching.xsl',
    select: 'count(&self;)',
  },
  {
    name: 'leaves a reference standing where its value would outgrow the cap',
    file: 'laughing.xsl',
    select: `count(${'&lol5;'.repeat(10 ** 4)})`,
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
]

/**
 * Stylesheets whose subset declares the parameter entity `chosen` more than
 * once, or only inside a comment, each paired with the files `subsetsOf` reads
 * for it and the `select` its `sum` expands to: the first live declaration
 * binds the name, so `passed-over.ent` is never read, as with xsltproc and
 * Saxon (#1559).
 * @type {Array.<{shape: string, file: string, read: Array.<string>,
 *  select: string}>}
 */
const BOUND = [
  {
    shape: 'a parameter entity is declared twice',
    file: 'declared-again.xsl',
    read: ['chosen.ent'],
    select: '7',
  },
  {
    shape: 'a stylesheet opening with a byte order mark declares one twice',
    file: 'declared-again-behind-a-mark.xsl',
    read: ['chosen.ent'],
    select: '7',
  },
  {
    shape: 'a comment declares a parameter entity again',
    file: 'declared-again-in-a-comment.xsl',
    read: ['chosen.ent'],
    select: '7',
  },
  {
    shape: 'an inline declaration binds a parameter entity first',
    file: 'declared-inline-first.xsl',
    read: [],
    select: '7',
  },
  {
    shape: 'a reference to a name past ASCII stands before the binding',
    file: 'bound-behind-a-wide-name.xsl',
    read: ['chosen.ent'],
    select: '7',
  },
  {
    shape: 'a reference to a name holding a colon stands before the binding',
    file: 'bound-behind-a-colon-name.xsl',
    read: ['chosen.ent'],
    select: '7',
  },
  {
    shape: 'only a comment declares a parameter entity',
    file: 'named-in-a-comment.xsl',
    read: [],
    select: '7',
  },
]

/**
 * Stylesheets referencing `lol9` of `laughing.xsl` more often than one value
 * or one document may grow by, each paired with what is read back once the
 * rest are left standing. Each resolves to sixty thousand characters, so
 * unbounded, twenty already join over a million (#1044).
 * @type {Array.<{name: string, file: string,
 *   read: function(Document): string, expected: string}>}
 */
const GROWN = [
  {
    name: 'leaves the references standing once an attribute would outgrow the cap',
    file: 'laughing-in-an-attribute.xsl',
    read: (doc) => doc.getElementsByTagName('xsl:value-of')[0]
      .getAttribute('select'),
    expected: `count(${'&lol5;'.repeat(10 ** 4)}${'&lol9;'.repeat(19)})`,
  },
  {
    name: 'leaves the references standing once a text would outgrow the cap',
    file: 'laughing-in-a-text.xsl',
    read: (doc) => doc.getElementsByTagName('xsl:text')[0].textContent,
    expected: `${'&lol5;'.repeat(10 ** 4)}${'&lol9;'.repeat(19)}`,
  },
  {
    name: 'leaves the references standing once a document would outgrow the cap',
    file: 'laughing-in-a-document.xsl',
    read: (doc) => String(
      Array.from(doc.getElementsByTagName('xsl:value-of')).filter(
        (one) => one.getAttribute('select') === 'count(&lol9;)').length),
    expected: '23',
  },
]

describe('helpers', function() {
  it('refuses to parse a file that does not exist', function() {
    assert.throws(() => xml.parsedFromFile(path.join(os.tmpdir(), 'no.xml')))
  })
  it('refuses to parse a directory', function() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xslint-help-'))
    let threw = false
    try {
      xml.parsedFromFile(dir)
    } catch {
      threw = true
    }
    fs.rmSync(dir, {recursive: true, force: true})
    assert.ok(threw)
  })
  it('reports YAML that does not parse', function() {
    assert.throws(() => yaml.parsedFromString('"unterminated'))
  })
  REFUSED.forEach(({name, content}) => {
    it(name, function() {
      assert.throws(() => xml.parsedFromString(content))
    })
  })
  it('reads the subset a parameter entity names beside the stylesheet',
    function() {
      const file = path.resolve(
        __dirname, 'resources', 'entities', 'behind-a-parameter-entity.xsl')
      assert.deepEqual(
        subsetsOf(file, fs.readFileSync(file, 'utf-8')),
        new Map([[
          'shared.ent',
          fs.readFileSync(path.resolve(path.dirname(file), 'shared.ent'),
            'utf-8'),
        ]]),
        [
          'cannot read the file a SYSTEM identifier names relative to the',
          'stylesheet declaring it (#1010)',
        ].join(' '),
      )
    })
  it('leaves out a parameter entity file the run cannot open', function() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xslint-'))
    const src = path.resolve(__dirname, 'resources', 'entities')
    const file = path.join(dir, 'sheet.xsl')
    const ent = path.join(dir, 'shared.ent')
    fs.copyFileSync(path.join(src, 'behind-a-parameter-entity.xsl'), file)
    fs.copyFileSync(path.join(src, 'shared.ent'), ent)
    fs.chmodSync(ent, 0o000)
    let opens = true
    try {
      fs.readFileSync(ent)
    } catch {
      opens = false
    }
    if (opens) {
      this.skip()
    }
    assert.deepEqual(
      subsetsOf(file, fs.readFileSync(file, 'utf-8')),
      new Map(),
      'crashed on an entity file that exists but cannot be opened (#1503)',
    )
  })
  it('binds the first of two declarations of one entity', function() {
    const file = path.resolve(
      __dirname, 'resources', 'entities', 'declared-twice.xsl')
    const content = fs.readFileSync(file, 'utf-8')
    assert.equal(
      xml.parsedFromString(content, subsetsOf(file, content))
        .getElementsByTagName('xsl:value-of')[0].getAttribute('select'),
      'count(//alpha)',
      [
        'bound the declaration standing after the one a parameter entity',
        'brought, where XML binds the first a document gives',
      ].join(' '),
    )
  })
  BOUND.forEach(({shape, file, read}) => {
    it(`reads only the file the first declaration names where ${shape}`,
      function() {
        const where = path.resolve(__dirname, 'resources', 'entities', file)
        assert.deepEqual(
          [...subsetsOf(where, fs.readFileSync(where, 'utf-8')).keys()],
          read,
          'read a file no declaration binding the parameter entity names',
        )
      })
  })
  BOUND.forEach(({shape, file, select}) => {
    it(`expands the entity the first declaration brings where ${shape}`,
      function() {
        const where = path.resolve(__dirname, 'resources', 'entities', file)
        const content = fs.readFileSync(where, 'utf-8')
        assert.equal(
          xml.parsedFromString(content, subsetsOf(where, content))
            .getElementsByTagName('xsl:value-of')[0].getAttribute('select'),
          select,
          'expanded an entity from a file no binding declaration names',
        )
      })
  })
  ABSENT.forEach(({name, file, absent, why}) => {
    it(name, function() {
      const where = path.resolve(__dirname, 'resources', 'hrefs', file)
      assert.deepEqual(
        [...absentOf(where, fs.readFileSync(where, 'utf-8'))].sort(),
        absent,
        why,
      )
    })
  })
  NESTED.forEach(({name, file, select}) => {
    it(name, function() {
      this.timeout(5000)
      const where = path.resolve(__dirname, 'resources', 'entities', file)
      const content = fs.readFileSync(where, 'utf-8')
      assert.equal(
        xml.parsedFromString(content, subsetsOf(where, content))
          .getElementsByTagName('xsl:value-of')[0].getAttribute('select'),
        select,
        'did not expand the replacement text of an entity until nothing was left',
      )
    })
  })
  GROWN.forEach(({name, file, read, expected}) => {
    it(name, function() {
      this.timeout(5000)
      const where = path.resolve(__dirname, 'resources', 'entities', file)
      const content = fs.readFileSync(where, 'utf-8')
      assert.equal(
        read(xml.parsedFromString(content, subsetsOf(where, content))),
        expected,
        'did not leave a reference standing where expanding it would outgrow the cap',
      )
    })
  })
})
