/*
 * SPDX-FileCopyrightText: Copyright (c) 2025-2026 Max Trunnikov
 * SPDX-License-Identifier: MIT
 */

const {validate} = require('../src/validators/xsl-validator')
const {GAP} = require('../src/tokens')
const {yaml} = require('../src/helpers')
const {kinds} = require('../src/resources/checks.json')
const {XMLSerializer} = require('@xmldom/xmldom')
const assert = require('assert')
const fs = require('fs')
const path = require('path')

/**
 * Sources whose content is well-formed enough to stay in the corpus.
 * @type {Array.<{name: string, file: string, content: string}>}
 */
const KEPT = [
  {
    name: 'should keep a well-formed stylesheet in the corpus',
    file: 'good.xsl',
    content: '<a><b/></a>',
  },
  {
    name: 'should keep a stylesheet that opens on a byte order mark',
    file: 'marked.xsl',
    content: '\uFEFF<a><b/></a>',
  },
  {
    name: 'should keep a stylesheet that declares an internal entity',
    file: 'declared.xsl',
    content: '<!DOCTYPE a [<!ENTITY sc "x">]>\n<a>&sc;</a>',
  },
  {
    name: 'should keep a stylesheet whose entities come from an external subset',
    file: 'external.xsl',
    content: '<!DOCTYPE a [<!ENTITY % ent SYSTEM "e.ent"> %ent;]>\n<a>&primary;</a>',
  },
  {
    name: 'should keep a stylesheet whose entity name holds a dot',
    file: 'dotted.xsl',
    content: '<!DOCTYPE a [<!ENTITY sc.name "x">]>\n<a>&sc.name;</a>',
  },
  {
    name: 'should keep a stylesheet whose entity name holds a hyphen',
    file: 'hyphened.xsl',
    content: '<!DOCTYPE a [<!ENTITY sc-name "x">]>\n<a>&sc-name;</a>',
  },
  {
    name: 'should keep a stylesheet whose entity name goes past ASCII',
    file: 'wide.xsl',
    content: '<!DOCTYPE a [<!ENTITY été "x">]>\n<a>&été;</a>',
  },
  {
    name: 'should keep a stylesheet whose dotted entity comes from a DTD',
    file: 'inherited.xsl',
    content: [
      '<!DOCTYPE a [<!ENTITY % ent SYSTEM "e.ent"> %ent;]>\n',
      '<a>&comment.block.parents;</a>',
    ].join(''),
  },
  {
    name: 'should keep a stylesheet whose dotted entity stands in an attribute',
    file: 'valued.xsl',
    content: '<!DOCTYPE a [<!ENTITY sc.name "x">]>\n<a b="&sc.name;"/>',
  },
  {
    name: 'should keep a stylesheet whose ampersand stands inside a comment',
    file: 'commented.xsl',
    content: '<a><!-- Tom & Jerry --></a>',
  },
  {
    name: 'should keep a stylesheet whose ampersand stands in a CDATA section',
    file: 'cdata.xsl',
    content: '<a><![CDATA[Tom & Jerry]]></a>',
  },
  {
    name: 'should keep a stylesheet whose ampersands all open a reference',
    file: 'escaped.xsl',
    content: '<a>&amp; &lt; &#38; &#x26; a&apos;b</a>',
  },
  {
    name: 'should keep a stylesheet whose section close is the only one',
    file: 'closed.xsl',
    content: '<a><![CDATA[x > y]]></a>',
  },
  {
    name: 'should keep a stylesheet whose section close stands in a comment',
    file: 'remarked.xsl',
    content: '<a><!-- ends on ]]> here --></a>',
  },
  {
    name: 'should keep a stylesheet whose section close stands in an instruction',
    file: 'instructed.xsl',
    content: '<a><?render ends on ]]> here?></a>',
  },
  {
    name: 'should keep a stylesheet whose section close stands in an attribute',
    file: 'attributed.xsl',
    content: '<a b="ends on ]]> here"/>',
  },
  {
    name: 'should keep a declaration whose ampersand opens a reference',
    file: 'bound.xsl',
    content: '<a xmlns:q="urn:x&amp;y"/>',
  },
]

/**
 * Sources reported as malformed and left out of the corpus.
 * @type {Array.<{name: string, file: string, content: string}>}
 */
const REPORTED = [
  {
    name: 'should report a malformed stylesheet as a defect',
    file: 'broken.xsl',
    content: '<a><b></a>',
  },
  {
    name: 'should report an undefined entity as a defect',
    file: 'entity.xsl',
    content: '<a>&nope; text</a>',
  },
  {
    name: 'should report a reference to an entity the subset leaves undeclared',
    file: 'gap.xsl',
    content: '<!DOCTYPE a [<!ENTITY sc "x">]>\n<a>&other;</a>',
  },
  {
    name: 'should report an ampersand that opens no reference in text',
    file: 'ampersand.xsl',
    content: '<a>Tom & Jerry</a>',
  },
  {
    name: 'should report an ampersand that opens no reference deep in the tree',
    file: 'buried.xsl',
    content: '<a><b/><c><d>Tom & Jerry</d></c></a>',
  },
  {
    name: 'should report an ampersand beside two that open a reference',
    file: 'mixed.xsl',
    content: '<a>&amp; & &lt;</a>',
  },
  {
    name: 'should report an ampersand closing on a semicolon far downstream',
    file: 'distant.xsl',
    content: '<a>Tom & Jerry</a><!-- ; -->',
  },
  {
    name: 'should report an ampersand that opens no reference in an attribute',
    file: 'attribute.xsl',
    content: '<a b="Tom & Jerry"/>',
  },
  {
    name: 'should report a bare ampersand standing in a later attribute',
    file: 'second.xsl',
    content: '<a b="ok" c="Tom & Jerry"/>',
  },
  {
    name: 'should report a bare ampersand in an attribute deep in the tree',
    file: 'nested.xsl',
    content: '<a><b/><c d="Tom & Jerry"/></a>',
  },
  {
    name: 'should report an ampersand whose semicolon never arrives in text',
    file: 'truncated.xsl',
    content: '<a>&amp Jerry</a>',
  },
  {
    name: 'should report an ampersand whose semicolon never arrives in a value',
    file: 'clipped.xsl',
    content: '<a b="&amp Jerry"/>',
  },
  {
    name: 'should report a stylesheet malformed behind a byte order mark',
    file: 'stamped.xsl',
    content: '\uFEFF<a><b></a>',
  },
  {
    name: 'should report an attribute value standing without any quotes',
    file: 'unquoted.xsl',
    content: '<a b=c/>',
  },
  {
    name: 'should report an attribute value opening on a quote it never closes',
    file: 'unclosed.xsl',
    content: '<a b=\'c"/>',
  },
  {
    name: 'should report a section close standing in text',
    file: 'orphan.xsl',
    content: '<a>x ]]> y</a>',
  },
  {
    name: 'should report a section close standing deep in the tree',
    file: 'sunken.xsl',
    content: '<a><b/><c><d>x ]]> y</d></c></a>',
  },
  {
    name: 'should report a section close beside one that truly closes',
    file: 'beside.xsl',
    content: '<a><![CDATA[x]]> ]]> y</a>',
  },
  {
    name: 'should report the first of three section closes standing in text',
    file: 'thrice.xsl',
    content: '<a>x ]]> y ]]> z ]]></a>',
  },
  {
    name: 'should report a section close a third bracket runs into',
    file: 'bracketed.xsl',
    content: '<a>x ]]]> y</a>',
  },
  {
    name: 'should report a bare ampersand in a namespace declaration',
    file: 'namespaced.xsl',
    content: '<a xmlns:q="urn:x&y"/>',
  },
  {
    name: 'should report a bare ampersand declaring the default namespace',
    file: 'defaulted.xsl',
    content: '<a xmlns="urn:x&y"/>',
  },
  {
    name: 'should report an unreachable entity in a namespace declaration',
    file: 'unbound.xsl',
    content: '<a xmlns:q="&nope;"/>',
  },
  {
    name: 'should report a namespace declaration standing behind an attribute',
    file: 'aside.xsl',
    content: '<a b="ok" xmlns:q="urn:x&y"/>',
  },
  {
    name: 'should report a namespace declaration deep in the tree',
    file: 'descended.xsl',
    content: '<a><b/><c xmlns:q="urn:x&y"/></a>',
  },
]

/**
 * Sources reported as malformed, each beside the line and column its defect
 * must stand at: where the parser met the fault, or where the forbidden
 * sequence it let stand begins, never the opening of the file (#1019).
 * @type {Array.<{name: string, content: string, place: Array.<number>}>}
 */
const PLACED = [
  {
    name: 'should place a tag mismatch at the element left open',
    content: '<a>\n\n  <b></a>',
    place: [3, 3],
  },
  {
    name: 'should place an undeclared prefix at the element spelling it',
    content: '<a>\n  <b/>\n    <q:c/>\n</a>',
    place: [3, 5],
  },
  {
    name: 'should place an undeclared prefix on an attribute at its element',
    content: '<a>\n <b q:c="d"/>\n</a>',
    place: [2, 2],
  },
  {
    name: 'should place an unquoted attribute value on its own line',
    content: '<a>\n<b c=d/></a>',
    place: [2, 1],
  },
  {
    name: 'should place a bare ampersand at the ampersand itself',
    content: '<a>\nTom & Jerry</a>',
    place: [2, 5],
  },
  {
    name: 'should place a section close at its first bracket',
    content: '<a>x\n  y ]]> z</a>',
    place: [2, 5],
  },
  {
    name: 'should place an undeclared entity at its ampersand',
    content: '<a>\n <b c="&nope;"/></a>',
    place: [2, 8],
  },
  {
    name: 'should place a fault behind a byte order mark on its line',
    content: '\uFEFF<a>\n  <b></a>',
    place: [2, 3],
  },
  {
    name: 'should place a document holding no element at its opening',
    content: 'plain text',
    place: [1, 1],
  },
]

/**
 * Sources reported as malformed, each beside the message key its defect must
 * carry: a prefix nothing binds is a namespace fault, remedied by declaring
 * it, and not a syntax fault to hunt for (#1019).
 * @type {Array.<{name: string, content: string, key: string}>}
 */
const WORDED = [
  {
    name: 'should call an undeclared element prefix a namespace fault',
    content: '<a>\n  <q:b/>\n</a>',
    key: 'namespace',
  },
  {
    name: 'should call an undeclared attribute prefix a namespace fault',
    content: '<a q:b="c"/>',
    key: 'namespace',
  },
  {
    name: 'should call an xmlns element prefix a namespace fault',
    content: '<a>\n  <xmlns:b/>\n</a>',
    key: 'namespace',
  },
  {
    name: 'should not call a rebound xml prefix one nothing declares',
    content: '<a><xml:b xmlns:xml="urn:q"/></a>',
    key: 'message',
  },
  {
    name: 'should call a tag mismatch a syntax fault',
    content: '<a><b></a>',
    key: 'message',
  },
  {
    name: 'should call a bare ampersand a syntax fault',
    content: '<a>Tom & Jerry</a>',
    key: 'message',
  },
]

/**
 * Sources whose declared entities expand into a `t` attribute value.
 * @type {Array.<{name: string, content: string, expected: string}>}
 */
const EXPAND = [
  {
    name: 'should expand an internal entity into the parsed value',
    content: '<!DOCTYPE a [<!ENTITY lc "\'abc\'">]>\n<a t="translate(.,&lc;,X)"/>',
    expected: 'translate(.,\'abc\',X)',
  },
  {
    name: 'should expand an entity whose name holds a dot',
    content: [
      '<!DOCTYPE a [<!ENTITY lc.set "\'abc\'">]>\n',
      '<a t="translate(.,&lc.set;,X)"/>',
    ].join(''),
    expected: 'translate(.,\'abc\',X)',
  },
  {
    name: 'should expand an entity whose name goes past ASCII',
    content: '<!DOCTYPE a [<!ENTITY été "\'abc\'">]>\n<a t="translate(.,&été;,X)"/>',
    expected: 'translate(.,\'abc\',X)',
  },
  {
    name: 'should expand a declared entity and leave an unresolvable one alone',
    content: [
      '<!DOCTYPE a [<!ENTITY lc \'abc\'> <!ENTITY % x SYSTEM "x.ent">]>\n',
      '<a t="&lc;-&primary;"/>',
    ].join(''),
    expected: 'abc-&primary;',
  },
]

/**
 * Sources whose entities stand in a text node, paired with the document each
 * expands into. A replacement text that spells an element is markup a parser
 * reads, never the characters a check would report as loose text, and one no
 * subset this run read declares stands for content we never saw rather than
 * for the seven characters spelling its name (#984).
 * @type {Array.<{name: string, content: string, expanded: string}>}
 */
const GRAFTED = [
  {
    name: 'should read an entity whose replacement is an element as markup',
    content: '<!DOCTYPE a [<!ENTITY mk "<b/>">]>\n<a>&mk;</a>',
    expanded: '<a><b/></a>',
  },
  {
    name: 'should keep the text standing on either side of such a reference',
    content: '<!DOCTYPE a [<!ENTITY mk "<b/>">]>\n<a>one &mk; two</a>',
    expanded: '<a>one <b/> two</a>',
  },
  {
    name: 'should place every reference one text node holds',
    content: '<!DOCTYPE a [<!ENTITY mk "<b/>">]>\n<a>&mk;&mk;</a>',
    expanded: '<a><b/><b/></a>',
  },
  {
    name: 'should read the markup in the prefixes its reference point binds',
    content: [
      '<!DOCTYPE a [<!ENTITY mk "<x:b/>">]>\n',
      '<a xmlns:x="urn:x">&mk;</a>',
    ].join(''),
    expanded: '<a xmlns:x="urn:x"><x:b/></a>',
  },
  {
    name: 'should escape what stood beside the markup rather than parse it',
    content: '<!DOCTYPE a [<!ENTITY mk "<b/>">]>\n<a>p &lt; q &mk;</a>',
    expanded: '<a>p &lt; q <b/></a>',
  },
  {
    name: 'should leave an entity whose replacement is characters as text',
    content: '<!DOCTYPE a [<!ENTITY mk "plain">]>\n<a>&mk;</a>',
    expanded: '<a>plain</a>',
  },
  {
    name: 'should read a reference no subset it reached declares as nothing',
    content: '<!DOCTYPE a SYSTEM "e.dtd">\n<a>&far;</a>',
    expanded: '<a/>',
  },
  {
    name: 'should leave the text standing around such a reference',
    content: '<!DOCTYPE a SYSTEM "e.dtd">\n<a>one &far; two</a>',
    expanded: '<a>one  two</a>',
  },
  {
    name: 'should place an attribute the markup carries where it stood',
    content: '<!DOCTYPE a [<!ENTITY mk "<b t=\'v\'/>">]>\n<a>&mk;</a>',
    expanded: '<a><b t="v"/></a>',
  },
  {
    name: 'should place what stands under what an entity brings',
    content: '<!DOCTYPE a [<!ENTITY mk "<b><c/></b>">]>\n<a>&mk;</a>',
    expanded: '<a><b><c/></b></a>',
  },
  {
    name: 'should reach a reference standing under an element of its own',
    content: '<!DOCTYPE a [<!ENTITY mk "deep">]>\n<a><b>&mk;</b></a>',
    expanded: '<a><b>deep</b></a>',
  },
  {
    name: 'should read an ampersand that was written out as itself',
    content: '<!DOCTYPE a SYSTEM "e.dtd">\n<a>&amp;far;</a>',
    expanded: '<a>&amp;far;</a>',
  },
]

/**
 * Sources holding characters outside the Char production of the XML version
 * they declare, as themselves or as a reference, in their text or in a literal
 * of their document type declaration, each refused one beside the line and
 * column of that character, and sources holding only their legal neighbours,
 * each with the files its parameter entities name, if any (#1524, #1540).
 * @type {{refused: Array.<{name: string, content: string, subsets: object,
 *   place: Array.<number>}>, kept: Array.<{name: string, content: string,
 *   subsets: object}>}}
 */
const CHARACTERS = yaml.parsedFromFile(
  path.resolve(__dirname, 'resources', 'malformed', 'characters.yaml'),
)

/**
 * Top-level elements as the corpus holds them, each a fixture, the place of
 * the element among the root's, and what it keeps: of data, an inline schema
 * among it, what the static phase reads and the names binding a prefix, and
 * of an extension declaration a 1.0 processor compiles, everything (#1316,
 * #1477).
 * @type {Array.<{name: string, fixture: string, index: number, kept: string}>}
 */
const HOLLOWED = yaml.parsedFromFile(
  path.resolve(__dirname, 'resources', 'top-level-data', 'hollowed.yaml'),
)

/**
 * A top-level element of a fixture under `test/resources` as the corpus holds
 * it, written without the namespace declarations a serializer adds and the
 * whitespace between its tags.
 * @param {string} fixture - The fixture file
 * @param {number} index - The place of the element among the root's
 * @return {string} - What of it the corpus keeps
 */
const keptOf = function(fixture, index) {
  const [{xsl}] = validate([{
    file: fixture,
    content: fs.readFileSync(
      path.resolve(__dirname, 'resources', fixture), 'utf-8',
    ),
  }]).corpus
  return new XMLSerializer().serializeToString(
    Array.from(xsl.documentElement.childNodes)
      .filter((child) => child.nodeType === child.ELEMENT_NODE)[index],
  ).replaceAll(/ xmlns:[\w-]+="[^"]*"/gu, '').replaceAll(new RegExp(`>${GAP}+<`, 'gu'), '><')
}

describe('xsl-validator', function() {
  HOLLOWED.forEach(({name, fixture, index, kept}) => {
    it(name, function() {
      assert.equal(
        keptOf(fixture, index), kept,
        'a top-level element does not keep what a processor reads of it',
      )
    })
  })
  it('should hand on a top-level data element as written', function() {
    const [{data}] = validate([{
      file: 'hollowed.xsl',
      content: fs.readFileSync(
        path.resolve(__dirname, 'resources', 'top-level-data', 'hollowed.xsl'),
        'utf-8',
      ),
    }]).corpus
    assert.equal(
      new XMLSerializer().serializeToString(data[4])
        .replaceAll(/ xmlns:[\w-]+="[^"]*"/gu, ''),
      '<doc:link xlink:href="{$link}"/>',
      'a top-level data element does not reach the corpus as written',
    )
  })
  KEPT.forEach(({name, file, content}) => {
    it(name, function() {
      assert.equal(validate([{file, content}]).corpus[0].file, file)
    })
  })
  REPORTED.forEach(({name, file, content}) => {
    it(name, function() {
      assert.equal(
        validate([{file, content}]).defects[0].name, 'malformed-stylesheet',
      )
    })
  })
  CHARACTERS.refused.forEach(({name, content, place, subsets = {}}) => {
    it(name, function() {
      assert.deepStrictEqual(
        validate([{
          file: 'c.xsl', content, subsets: new Map(Object.entries(subsets)),
        }]).defects
          .map((defect) => [defect.name, defect.line, defect.pos]),
        [['malformed-stylesheet', ...place]],
        'a character XML forbids is not reported where it stands',
      )
    })
  })
  CHARACTERS.kept.forEach(({name, content, subsets = {}}) => {
    it(name, function() {
      assert.deepStrictEqual(
        validate([{
          file: 'k.xsl', content, subsets: new Map(Object.entries(subsets)),
        }]).defects, [],
        'a character XML admits is reported as malformed',
      )
    })
  })
  PLACED.forEach(({name, content, place}) => {
    it(name, function() {
      const [found] = validate([{file: 'p.xsl', content}]).defects
      assert.deepStrictEqual(
        [found.line, found.pos], place,
        'a malformed stylesheet is not reported where the parser met its fault',
      )
    })
  })
  WORDED.forEach(({name, content, key}) => {
    it(name, function() {
      assert.equal(
        validate([{file: 'w.xsl', content}]).defects[0].message,
        kinds.validation['malformed-stylesheet'][key],
        'a malformed stylesheet does not say which kind of fault it holds',
      )
    })
  })
  EXPAND.forEach(({name, content, expected}) => {
    it(name, function() {
      assert.equal(
        validate([{file: 'e.xsl', content}])
          .corpus[0].xsl.documentElement.getAttribute('t'),
        expected,
      )
    })
  })
  GRAFTED.forEach(({name, content, expanded}) => {
    it(name, function() {
      assert.equal(
        new XMLSerializer().serializeToString(
          validate([{file: 'g.xsl', content}]).corpus[0].xsl.documentElement,
        ),
        expanded,
      )
    })
  })
  it('should not leak parser diagnostics to the console', function() {
    const original = console.error
    const lines = []
    console.error = (...args) => lines.push(args.join(' '))
    try {
      validate([{file: 'broken.xsl', content: '<a><b></a>'}])
    } finally {
      console.error = original
    }
    assert.equal(lines.length, 0)
  })
  it('should leave a malformed stylesheet out of the corpus', function() {
    const {corpus} = validate([
      {file: 'broken.xsl', content: '<a><b></a>'},
    ])
    assert.equal(corpus.length, 0)
  })
  it('should keep only the parseable stylesheets when sources are mixed',
    function() {
      const {corpus} = validate([
        {file: 'good.xsl', content: '<a><b/></a>'},
        {file: 'broken.xsl', content: '<a><b></a>'},
      ])
      assert.equal(corpus[0].file, 'good.xsl')
    })
  it('should report one defect per malformed stylesheet when mixed',
    function() {
      const {defects} = validate([
        {file: 'good.xsl', content: '<a><b/></a>'},
        {file: 'broken.xsl', content: '<a><b></a>'},
      ])
      assert.equal(defects.length, 1)
    })
  it('should not report a malformed stylesheet when its check is suppressed',
    function() {
      const {defects} = validate(
        [{file: 'broken.xsl', content: '<a><b></a>'}],
        ['malformed-stylesheet'],
      )
      assert.equal(defects.length, 0)
    })
})
