/*
 * SPDX-FileCopyrightText: Copyright (c) 2025-2026 Max Trunnikov
 * SPDX-License-Identifier: MIT
 */

const {subsetsOf, unresolved, xml, yaml} = require('../src/helpers')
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
 * Stylesheets whose subset declares `sum`, or the parameter entity `chosen`,
 * more than once, inside a comment, an instruction, a literal no reference
 * expands, or a conditional section of the file `chosen` brings, each paired
 * with the files `subsetsOf` reads and the `select` its `sum` expands to, as
 * with xsltproc and Saxon (#1559, #1570).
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
  {
    shape: 'a literal declares a parameter entity again',
    file: 'declared-again-as-a-literal.xsl',
    read: ['chosen.ent'],
    select: '7',
  },
  {
    shape: 'a comment declares a general entity first',
    file: 'declared-first-in-a-comment.xsl',
    read: [],
    select: '7',
  },
  {
    shape: 'an instruction declares a general entity first',
    file: 'declared-first-in-an-instruction.xsl',
    read: [],
    select: '7',
  },
  {
    shape: 'a literal no reference expands declares a general entity first',
    file: 'declared-first-in-an-idle-literal.xsl',
    read: [],
    select: '7',
  },
  {
    shape: 'a literal a reference expands declares a general entity first',
    file: 'declared-first-in-a-literal.xsl',
    read: [],
    select: '7',
  },
  {
    shape: 'an included section declares a general entity',
    file: 'declared-in-an-included-section.xsl',
    read: ['included.ent'],
    select: '7',
  },
  {
    shape: 'an ignored section stands before the declaration',
    file: 'declared-after-an-ignored-section.xsl',
    read: ['ignored-before.ent'],
    select: '7',
  },
  {
    shape: 'a parameter entity switches a section on',
    file: 'declared-in-a-switched-section.xsl',
    read: ['switched.ent'],
    select: '7',
  },
  {
    shape: 'an included section declares a value XPath refuses',
    file: 'declared-wrong-in-an-included-section.xsl',
    read: ['included-wrong.ent'],
    select: '7 +',
  },
  {
    shape: 'nested ignored sections declare a general entity first',
    file: 'declared-first-in-an-ignored-section.xsl',
    read: ['ignored-first.ent'],
    select: '7',
  },
]

/**
 * Entity files nesting twenty thousand levels deep, each generated whole and
 * declaring `sum` as `7` at the bottom: included sections, and a chain of
 * parameter entities each naming the next, declared from the bottom up or,
 * as xsltproc and Saxon refuse, from the top down (#1570).
 * @type {Array.<{shape: string, entities: function(): string}>}
 */
const DEEP = [
  {
    shape: 'included sections nest twenty thousand deep',
    entities: () => [
      '<![INCLUDE['.repeat(20000),
      '<!ENTITY sum "7">',
      ']]>'.repeat(20000),
    ].join(''),
  },
  {
    shape: 'a chain of twenty thousand parameter entities is declared up',
    entities: () => [
      `<!ENTITY % a20000 "<!ENTITY sum '7'>">`,
      ...[...Array(19999).keys()].map(
        (index) => `<!ENTITY % a${19999 - index} "%a${20000 - index};">`),
      '%a1;',
    ].join('\n'),
  },
  {
    shape: 'a chain of twenty thousand parameter entities is declared down',
    entities: () => [
      ...[...Array(19999).keys()].map(
        (index) => `<!ENTITY % a${index + 1} "%a${index + 2};">`),
      `<!ENTITY % a20000 "<!ENTITY sum '7'>">`,
      '%a1;',
    ].join('\n'),
  },
]

/**
 * Stylesheets whose `sum` a declaration xslint cannot place gives: one in a
 * file a nested system literal names relative to the file declaring it, which
 * `subsetsOf` never reads, and one after a section no keyword switches, which
 * xsltproc and Saxon refuse. Each leaves `&sum;` standing (#1570).
 * @type {Array.<{shape: string, file: string}>}
 */
const LEFT = [
  {
    shape: 'a parameter entity file names another relative to itself',
    file: 'brought-from-a-nested-file.xsl',
  },
  {
    shape: 'a section opens with a keyword no entity declares',
    file: 'declared-after-an-unswitched-section.xsl',
  },
]

/**
 * Stylesheets whose `sum` an external identifier declares and whose text
 * references it as `[&sum;]`, which reads back as the brackets alone, the
 * content of a file nobody read, where xsltproc and Saxon-HE 12.5 print
 * `[seven]` (#1578).
 * @type {Array.<{shape: string, file: string}>}
 */
const OUTSIDE = [
  {
    shape: 'a system identifier declares it',
    file: 'external-in-a-text.xsl',
  },
  {
    shape: 'a public identifier declares it',
    file: 'external-by-a-public-identifier-in-a-text.xsl',
  },
  {
    shape: 'an inline declaration of its name follows',
    file: 'external-first-in-a-text.xsl',
  },
]

/**
 * Stylesheets referencing an entity declared by an external identifier where
 * XML refuses it, as xsltproc and Saxon-HE 12.5 both do: an external one in an
 * attribute value, and an unparsed one anywhere (#1578).
 * @type {Array.<{name: string, file: string}>}
 */
const BARRED = [
  {
    name: 'refuses an external entity an attribute value references',
    file: 'external-in-an-attribute.xsl',
  },
  {
    name: 'refuses an unparsed entity a text references',
    file: 'unparsed-in-a-text.xsl',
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

/**
 * Stylesheets spelling `&x;` behind `&amp;`, `&#38;` or `&#x26;`, each paired
 * with what is read back: the text `&x;`, as xsltproc and Saxon-HE 12.5 read
 * it, while a reference the source spells beside it still expands, or stands
 * for the content of a subset nobody read (#1565).
 * @type {Array.<{name: string, file: string, read: function(Document): string,
 *  expected: string}>}
 */
const ESCAPED = [
  {
    name: 'reads an escaped reference in an attribute as the text it spells',
    file: 'escaped-in-an-attribute.xsl',
    read: (doc) => doc.getElementsByTagName('xsl:value-of')[0]
      .getAttribute('select'),
    expected: '&x;',
  },
  {
    name: 'expands only the reference an attribute spells beside escaped ones',
    file: 'escaped-beside-a-reference-in-an-attribute.xsl',
    read: (doc) => doc.getElementsByTagName('xsl:value-of')[0]
      .getAttribute('select'),
    expected: 'concat(1, \'&x;\', \'&x;\', \'&x;\')',
  },
  {
    name: 'reads an escaped reference in a text as the text it spells',
    file: 'escaped-in-a-text.xsl',
    read: (doc) => doc.getElementsByTagName('xsl:text')[0].textContent,
    expected: '&x;',
  },
  {
    name: 'expands only the reference a text spells beside escaped ones',
    file: 'escaped-beside-a-reference-in-a-text.xsl',
    read: (doc) => doc.getElementsByTagName('xsl:text')[0].textContent,
    expected: '&x;|1|&x;|&x;',
  },
  {
    name: 'keeps an escaped reference beside one to a subset nobody read',
    file: 'escaped-beside-an-unread-reference.xsl',
    read: (doc) => doc.getElementsByTagName('xsl:text')[0].textContent,
    expected: '&y;|',
  },
]

/**
 * Stylesheets whose expansion leaves a node holding `&name;`, each paired with
 * how to reach it and whether a reference the source spells still stands
 * there, unread, reaching itself or past the cap, or only an escaped `&`
 * spells it (#1573).
 * @type {Array.<{name: string, file: string, read: function(Document): Node,
 *  expected: boolean}>}
 */
const STANDING = [
  {
    name: 'marks an attribute holding a reference to a subset nobody read',
    file: 'escaped-beside-an-unread-reference-in-an-attribute.xsl',
    read: (doc) => doc.getElementsByTagName('xsl:value-of')[1]
      .getAttributeNode('select'),
    expected: true,
  },
  {
    name: 'marks an attribute holding a reference reaching itself',
    file: 'cyclic.xsl',
    read: (doc) => doc.getElementsByTagName('xsl:value-of')[0]
      .getAttributeNode('select'),
    expected: true,
  },
  {
    name: 'marks an attribute whose references outgrow the cap',
    file: 'laughing-in-an-attribute.xsl',
    read: (doc) => doc.getElementsByTagName('xsl:value-of')[0]
      .getAttributeNode('select'),
    expected: true,
  },
  {
    name: 'marks a text whose references outgrow the cap',
    file: 'laughing-in-a-text.xsl',
    read: (doc) => doc.getElementsByTagName('xsl:text')[0].firstChild,
    expected: true,
  },
  {
    name: 'marks an attribute an entity brought holding a reference',
    file: 'unread-reference-brought-by-an-entity.xsl',
    read: (doc) => doc.getElementsByTagName('xsl:value-of')[0]
      .getAttributeNode('select'),
    expected: true,
  },
  {
    name: 'leaves an attribute whose reference the source escapes unmarked',
    file: 'escaped-beside-an-unread-reference-in-an-attribute.xsl',
    read: (doc) => doc.getElementsByTagName('xsl:value-of')[0]
      .getAttributeNode('select'),
    expected: false,
  },
  {
    name: 'leaves a text whose reference the source escapes unmarked',
    file: 'escaped-beside-an-unread-reference.xsl',
    read: (doc) => doc.getElementsByTagName('xsl:text')[0].firstChild,
    expected: false,
  },
  {
    name: 'leaves a text escaping a reference beside an expanded one unmarked',
    file: 'escaped-beside-a-reference-in-a-text.xsl',
    read: (doc) => doc.getElementsByTagName('xsl:text')[0].firstChild,
    expected: false,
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
  it('reads a parameter entity file in the encoding it declares', function() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xslint-'))
    const src = path.resolve(__dirname, 'resources', 'entities')
    const file = path.join(dir, 'sheet.xsl')
    const text = fs.readFileSync(path.join(src, 'declared.ent'), 'utf-8')
      .replace('"UTF-8"', '"ISO-8859-1"')
    fs.copyFileSync(path.join(src, 'behind-a-parameter-entity.xsl'), file)
    fs.writeFileSync(path.join(dir, 'shared.ent'), Buffer.from(text, 'latin1'))
    assert.deepEqual(
      subsetsOf(file, fs.readFileSync(file, 'utf-8')),
      new Map([['shared.ent', text]]),
      'read a Latin-1 entity file as UTF-8, past its text declaration (#1445)',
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
  it('refuses an external entity an inline declaration of its name follows',
    function() {
      const file = path.resolve(
        __dirname, 'resources', 'entities', 'declared-first-as-external.xsl')
      const content = fs.readFileSync(file, 'utf-8')
      assert.throws(
        () => xml.parsedFromString(content, subsetsOf(file, content)),
        /Couldn't parse XML/,
        'bound the inline declaration after the external one binding the name',
      )
    })
  it('expands a parameter entity whose literal names itself only once',
    function() {
      const file = path.resolve(
        __dirname, 'resources', 'entities', 'expanding-itself.xsl')
      const content = fs.readFileSync(file, 'utf-8')
      assert.equal(
        xml.parsedFromString(content, subsetsOf(file, content))
          .getElementsByTagName('xsl:value-of')[0].getAttribute('select'),
        '7',
        'did not stop expanding a parameter entity that names itself',
      )
    })
  it('preserves a carriage return beside an expanded entity', function() {
    const where = path.resolve(
      __dirname, 'resources', 'entities', 'carriage-return.xsl',
    )
    const content = fs.readFileSync(where, 'utf-8')
    assert.equal(
      xml.parsedFromString(content, subsetsOf(where, content))
        .getElementsByTagName('xsl:text')[0].textContent,
      'Ex\ry',
      'cannot normalize a referenced carriage return while expanding an entity',
    )
  })
  OUTSIDE.forEach(({shape, file}) => {
    it(`reads an external entity a text references where ${shape}`,
      function() {
        const where = path.resolve(__dirname, 'resources', 'entities', file)
        const content = fs.readFileSync(where, 'utf-8')
        assert.equal(
          xml.parsedFromString(content, subsetsOf(where, content))
            .getElementsByTagName('xsl:text')[0].textContent,
          '[]',
          'did not read an external entity in content as a file nobody read',
        )
      })
  })
  BARRED.forEach(({name, file}) => {
    it(name, function() {
      const where = path.resolve(__dirname, 'resources', 'entities', file)
      const content = fs.readFileSync(where, 'utf-8')
      assert.throws(
        () => xml.parsedFromString(content, subsetsOf(where, content)),
        /entity "sum"/,
        'accepted a reference XML forbids to an entity an external identifier declares',
      )
    })
  })
  DEEP.forEach(({shape, entities}) => {
    it(`reads an entity file where ${shape}`, function() {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xslint-'))
      const file = path.join(dir, 'sheet.xsl')
      fs.copyFileSync(
        path.resolve(
          __dirname, 'resources', 'entities',
          'declared-in-an-included-section.xsl'),
        file)
      fs.writeFileSync(path.join(dir, 'included.ent'), entities())
      const content = fs.readFileSync(file, 'utf-8')
      assert.equal(
        xml.parsedFromString(content, subsetsOf(file, content))
          .getElementsByTagName('xsl:value-of')[0].getAttribute('select'),
        '7',
        'did not read an entity file whose declarations nest deep',
      )
    })
  })
  LEFT.forEach(({shape, file}) => {
    it(`leaves the entity standing where ${shape}`, function() {
      const where = path.resolve(__dirname, 'resources', 'entities', file)
      const content = fs.readFileSync(where, 'utf-8')
      assert.equal(
        xml.parsedFromString(content, subsetsOf(where, content))
          .getElementsByTagName('xsl:value-of')[0].getAttribute('select'),
        '&sum;',
        'bound an entity from a declaration the run cannot place',
      )
    })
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
          'expanded an entity no declaration binding its name gives',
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
  ESCAPED.forEach(({name, file, read, expected}) => {
    it(name, function() {
      const where = path.resolve(__dirname, 'resources', 'entities', file)
      const content = fs.readFileSync(where, 'utf-8')
      assert.equal(
        read(xml.parsedFromString(content, subsetsOf(where, content))),
        expected,
        'read a reference the source escapes as the entity it names',
      )
    })
  })
  STANDING.forEach(({name, file, read, expected}) => {
    it(name, function() {
      const where = path.resolve(__dirname, 'resources', 'entities', file)
      const content = fs.readFileSync(where, 'utf-8')
      assert.equal(
        unresolved(
          read(xml.parsedFromString(content, subsetsOf(where, content))),
        ),
        expected,
        'told a reference left standing apart from an escaped ampersand wrongly',
      )
    })
  })
})
