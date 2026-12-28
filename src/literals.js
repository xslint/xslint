/*
 * SPDX-FileCopyrightText: Copyright (c) 2025-2026 Max Trunnikov
 * SPDX-License-Identifier: MIT
 */

/*
 * Which elements of a stylesheet are literal result elements, copying the
 * namespaces in scope into the output, whether any does so unexcluded, and
 * where a prefix qualifies a name in what a document says. Both namespace
 * checks ask it, a linter requiring no other (#1174, #1455), and
 * `unknown-xslt-attribute` asks `literal` which elements are copied (#1498).
 * `undefined-named-template`, `undefined-template-parameter`,
 * `missing-template-parameter`, `undefined-key` and `undefined-variable` ask
 * `documentary` too, since no processor compiles a call inside top-level data,
 * nor a reference there that the static phase does not read (#208, #1306),
 * and the XSL validator hollows data by it (#1316, #1477).
 */

const {ROOTS, xslt} = require('./precedence')
const {GAPS, NAMED, TOKENS} = require('./tokens')
const {parseOf} = require('./syntax')
const {XSLT, since, versionOf} = require('./xsl-version')

/**
 * The namespace of what the XSL validator puts in place of an XSLT element of
 * top-level data, carrying only what the static phase reads on it, which no
 * check selecting an XSLT element judges (#1316).
 * @type {string}
 */
const PROXY = 'https://github.com/xslint/xslint/proxy'

/**
 * The roots of each document read so far, as `rootsOf` found them.
 * @type {WeakMap.<Document, Array.<Element>>}
 */
const HELD = new WeakMap()

/**
 * Whether no XSLT root stands above the element.
 * @param {Element} element - Element to test
 * @return {boolean} - True when no ancestor is a root
 */
const outermost = function(element) {
  let node = element.parentNode
  while (node.nodeType === node.ELEMENT_NODE && !xslt(node, ROOTS)) {
    node = node.parentNode
  }
  return node.nodeType !== node.ELEMENT_NODE
}

/**
 * The XSLT roots of a document: its element when that is one, or else each
 * stylesheet embedded below an element of another vocabulary, as
 * `<?xml-stylesheet href="#id"?>` names one, and none inside another (#1531).
 * @param {Document} xsl - Parsed document
 * @return {Array.<Element>} - Each root, none for a simplified stylesheet
 */
const rootsOf = function(xsl) {
  if (!HELD.has(xsl)) {
    let roots = [xsl.documentElement]
    if (!xslt(xsl.documentElement, ROOTS)) {
      roots = ROOTS.flatMap(
        (name) => Array.from(xsl.getElementsByTagNameNS(XSLT, name)),
      ).filter((root) => outermost(root))
    }
    HELD.set(xsl, roots)
  }
  return HELD.get(xsl)
}

/**
 * The roots a processor compiles a document from: each one `rootsOf` gives,
 * or the document element of a simplified stylesheet (#1537).
 * @param {Document} xsl - Parsed document
 * @return {Array.<Element>} - Each root, one at least
 */
const scopesOf = function(xsl) {
  let scopes = rootsOf(xsl)
  if (scopes.length === 0) {
    scopes = [xsl.documentElement]
  }
  return scopes
}

/**
 * The elements whose namespace declarations are in scope at a root: the root
 * itself and each element holding it, as a host holds an embedded stylesheet
 * (#1537).
 * @param {Element} root - The stylesheet root
 * @return {Array.<Element>} - Each one, the outermost first
 */
const lineageOf = function(root) {
  let lineage = []
  for (let node = root; node.nodeType === node.ELEMENT_NODE;
    node = node.parentNode) {
    lineage = [node].concat(lineage)
  }
  return lineage
}

/**
 * Whether the element is data a processor never instantiates: a non-XSLT
 * child of the nearest XSLT root, as a `doc:doc` block (#1006), or within one,
 * an `xsl:import-schema` schema (#1174), or what a host holds outside its
 * embedded stylesheet (#1531). Below 2.0 an extension child is code: xsltproc
 * compiles an EXSLT `func:function`, which Saxon ignores (#1306).
 * @param {Element} element - Element to test
 * @return {boolean} - True for data outside every sequence constructor
 */
const documentary = function(element) {
  let top = element
  let schema = false
  while (!xslt(top, ROOTS) && !xslt(top.parentNode, ROOTS) &&
    top.parentNode.nodeType === top.ELEMENT_NODE) {
    top = top.parentNode
    schema = schema || xslt(top, ['import-schema'])
  }
  let data = !xslt(top, ROOTS) && rootsOf(element.ownerDocument).length > 0
  if (xslt(top.parentNode, ROOTS)) {
    data = schema || (top.namespaceURI !== XSLT &&
      (since(versionOf(top), '2.0') || !instructed(top)))
  }
  return data
}

/**
 * The attribute an element lists prefixes in under a local name: the plain
 * one on an XSLT element, the one in the XSLT namespace on any other, whose
 * plain namesake is a result attribute (#1040).
 * @param {Element} element - The element to read
 * @param {string} name - The local name of the attribute
 * @return {Array.<string>} - The tokens it spells
 */
const spelled = function(element, name) {
  let value = element.getAttributeNS(XSLT, name)
  if (element.namespaceURI === XSLT) {
    value = element.getAttribute(name)
  }
  return (value || '').split(GAPS).filter(Boolean)
}

/**
 * Whether a processor reads the prefix list an element spells: a 1.0 one
 * reads the plain attribute on the root alone, and none can see past a 3.0
 * shadow attribute, whose value a static parameter settles (#1174).
 * @param {Element} element - The element to read
 * @param {string} name - The local name of the attribute
 * @return {boolean} - True when the spelled tokens are the ones in force
 */
const known = function(element, name) {
  let shadow = element.hasAttributeNS(XSLT, `_${name}`)
  let plain = true
  if (element.namespaceURI === XSLT) {
    shadow = element.hasAttribute(`_${name}`)
    plain = xslt(element, ROOTS) || since(versionOf(element), '2.0')
  }
  return plain && !shadow
}

/**
 * The prefixes an element's list holds as far as a scan can know them, none
 * where `known` doubts the spelled ones.
 * @param {Element} element - The element to read
 * @param {string} name - The local name of the attribute
 * @return {Array.<string>} - The tokens in force
 */
const listOf = function(element, name) {
  let tokens = []
  if (known(element, name)) {
    tokens = spelled(element, name)
  }
  return tokens
}

/**
 * Whether a test holds for the element or one of its ancestors up to the
 * nearest XSLT root, the scope a prefix list on an XSLT or literal element
 * governs: no processor reads one on a host holding the root (#1537).
 * @param {Element} element - Element to start from
 * @param {function(Element): boolean} test - What to ask of each one
 * @return {boolean} - True when the element or an ancestor passes
 */
const along = function(element, test) {
  let found = false
  let node = element
  let past = false
  while (!past && node.nodeType === node.ELEMENT_NODE) {
    found = found || test(node)
    past = xslt(node, ROOTS)
    node = node.parentNode
  }
  return found
}

/**
 * Whether the element stands in an extension namespace, its prefix one an
 * `extension-element-prefixes` on itself or an ancestor names.
 * @param {Element} element - Element to test
 * @return {boolean} - True for an extension element
 */
const instructed = function(element) {
  return along(element, (node) =>
    listOf(node, 'extension-element-prefixes')
      .includes(element.prefix ?? '#default'))
}

/**
 * Whether the element is a literal result element, copied into the output
 * with the namespaces in scope: a non-XSLT element that is not data, and not
 * an extension instruction.
 * @param {Element} element - Element to test
 * @return {boolean} - True for a literal result element
 */
const literal = function(element) {
  return element.namespaceURI !== XSLT && !documentary(element) &&
    !instructed(element)
}

/**
 * Whether `#all` keeps every namespace of an element out of the output: a
 * prefix list on itself or an ancestor names it where XSLT 2.0 is in force,
 * since a 1.0 processor reads it as a prefix nothing binds (#1174).
 * @param {Element} element - Element to test
 * @return {boolean} - True when no namespace of it reaches the output
 */
const shut = function(element) {
  return along(element, (node) =>
    listOf(node, 'exclude-result-prefixes').includes('#all') &&
    since(versionOf(node), '2.0'))
}

/**
 * The namespace URI a prefix list token stands for at the element listing it:
 * the default namespace for `#default`, else the one its prefix binds there,
 * null where it binds none.
 * @param {Element} element - The element holding the list
 * @param {string} token - A token of the list
 * @return {?string} - The namespace URI, or null
 */
const resolved = function(element, token) {
  let prefix = token
  if (token === '#default') {
    prefix = ''
  }
  return element.lookupNamespaceURI(prefix)
}

/**
 * Whether a prefix list on the element or an ancestor up to the nearest XSLT
 * root names `#all`, or a token bound there to the namespace URI (#1569), or
 * hides its tokens behind a 3.0 shadow attribute, which withholds all a scan
 * knows of (#1561). Below 2.0 only the list on a root counts, since xsltproc
 * reads none on another element (#1174).
 * @param {Element} element - Element to test
 * @param {string} uri - Namespace URI to look for, none to ask of `#all` alone
 * @return {boolean} - True when the element copies no namespace it names
 */
const withheld = function(element, uri = undefined) {
  return along(element, (node) =>
    ((!known(node, 'exclude-result-prefixes') &&
      since(versionOf(node), '3.0')) ||
      spelled(node, 'exclude-result-prefixes').some((token) =>
        token === '#all' || resolved(node, token) === uri)) &&
    (xslt(node, ROOTS) || node === node.ownerDocument.documentElement ||
      since(versionOf(node), '2.0')))
}

/**
 * Whether an `extension-element-prefixes` on the element or an ancestor up to
 * the nearest XSLT root binds a token to the namespace URI, which keeps it out
 * of what the element copies (#1086, #1566).
 * @param {Element} element - Element to test
 * @param {string} uri - Namespace URI to look for
 * @return {boolean} - True when the element copies no namespace of the URI
 */
const extended = function(element, uri) {
  return along(element, (node) =>
    listOf(node, 'extension-element-prefixes').some((token) =>
      resolved(node, token) === uri))
}

/**
 * Whether the output carries the namespaces the root declares: a literal
 * result element copies every one in scope that `#all` does not exclude, so
 * deleting one that names nothing still changes what the stylesheet writes.
 * @param {Array.<Element>} elements - Every element of the document
 * @return {boolean} - True when a literal result element copies them
 */
const carried = function(elements) {
  return elements.some((element) => literal(element) && !shut(element))
}

/**
 * What finds a prefix qualifying a name in a text: the prefix and its colon,
 * with no name character in front unless an axis ends there, so `tei:y` is no
 * use of `i` while `child::tei:y` is one of `tei`, and no second colon behind,
 * so an axis is no use of a prefix spelled like it (#999).
 * @param {string} prefix - Prefix to look for
 * @return {RegExp} - The pattern of its use
 */
const qualifying = function(prefix) {
  return new RegExp(
    `(?:(?<!${NAMED.source})|(?<=::))${prefix.replaceAll('.', '\\.')}:(?!:)`, 'u',
  )
}

/**
 * The kinds a qualified name is lexed as, a prefixed function standing
 * before its bracket being one of its own.
 * @type {Array.<string>}
 */
const NAMES = [TOKENS.NAME, TOKENS.USER_FUNCTION]

/**
 * The kinds holding a literal, whose text names a prefix as surely as a step
 * does in `function-available('ext:name')`, and is read as text for it.
 * @type {Array.<string>}
 */
const LITERALS = [TOKENS.STRING, TOKENS.UNCLOSED]

/**
 * Whether a token stream qualifies a name with a prefix: a name spelled with
 * it, a wildcard it opens (`tei:*`, lexed as three tokens), or a literal
 * holding it. The lexer decides where a name begins, so `tei:p` is no use of
 * `i` and `last()-tei:x` is one of `tei` (#1041, #1462).
 * @param {Array.<{type: string, value: string}>} tokens - Lexed expression
 * @param {string} prefix - Prefix to look for
 * @param {RegExp} pattern - The pattern of its use in a text
 * @return {boolean} - True when the prefix is used
 */
const qualifies = function(tokens, prefix, pattern) {
  return tokens.some((token, index) =>
    (NAMES.includes(token.type) && token.value.startsWith(`${prefix}:`)) ||
    (token.type === TOKENS.NAME && token.value === prefix &&
      tokens[index + 1]?.type === TOKENS.COLON &&
      tokens[index + 2]?.type === TOKENS.MULTI) ||
    (LITERALS.includes(token.type) && pattern.test(token.value)),
  )
}

/**
 * The literals an expression holds, quotes and all, each text a `LITERALS`
 * token carries: where a string the result may receive spells a prefix as
 * surely as text does (#1577).
 * @param {{node: Node, expression: string}} found - The record to read
 * @return {Array.<string>} - Each literal it holds
 */
const quoted = function(found) {
  return parseOf(found).tokens.filter((token) => LITERALS.includes(token.type))
    .map((token) => token.value)
}

/**
 * Each node of a document mapped to the expression records it carries.
 * @param {Array.<object>} founds - The records `expressionsOf` yields
 * @return {Map.<Node, Array.<object>>} - The records of each node
 */
const recordsOf = function(founds) {
  const records = new Map()
  for (const found of founds) {
    records.set(found.node, (records.get(found.node) ?? []).concat([found]))
  }
  return records
}

/**
 * The value of a node with the expressions it carries blanked out, leaving
 * the text around them: the `tei:` of `mode="tei:toc"`, none of `{tei:p}`.
 * @param {Node} node - An attribute, a text node or a CDATA section
 * @param {Map.<Node, Array.<object>>} records - The records of each node
 * @return {string} - Its value with no expression left in it
 */
const blanked = function(node, records) {
  return (records.get(node) ?? []).reduce(
    (value, found) => [
      value.slice(0, found.start),
      ' '.repeat(found.expression.length),
      value.slice(found.start + found.expression.length),
    ].join(''),
    node.nodeValue,
  )
}

/**
 * What finds a prefix qualifying a name in text: a use `qualifying` finds,
 * followed by the first character of a name or the `*` of an aliased
 * wildcard, so neither `Note: see`, `http://x`, `{x: 0}` in a script nor
 * `Form f: fill in` spells a prefix.
 * @param {string} prefix - Prefix to look for
 * @return {RegExp} - The pattern of its use
 */
const named = function(prefix) {
  return new RegExp(`${qualifying(prefix).source}(?=[\\p{L}\\p{Nl}_*])`, 'u')
}

/**
 * The instructions whose content never reaches the result as markup: a message
 * goes to the processor, an assertion's to the error it raises, and a comment
 * or a processing instruction holds text no namespace binds.
 * @type {Array.<string>}
 */
const MUTED = ['message', 'assert', 'comment', 'processing-instruction']

/**
 * The elements no instruction `MUTED` names holds, whose text a sequence
 * constructor writes or data says, wherever it stands: in an `xsl:if`, a
 * named template or a variable as much as in a literal result element (#1577).
 * @param {Array.<Element>} elements - The elements to read
 * @return {Array.<Element>} - Each one whose text is heard
 */
const audible = function(elements) {
  const muted = new Set(unfolded(elements.filter((element) =>
    element.namespaceURI === XSLT && MUTED.includes(element.localName))))
  return elements.filter((element) => !muted.has(element))
}

/**
 * The text and CDATA sections each `audible` element holds, with the
 * expressions they carry blanked out: what a sequence constructor writes, and
 * what data says, where a qualified name needs its prefix bound as much as in
 * a value (#1562).
 * @param {Map.<Node, Array.<object>>} records - The records of each node
 * @param {Array.<Element>} elements - The elements to read
 * @return {Array.<string>} - Each text they hold
 */
const spoken = function(records, elements) {
  return audible(elements)
    .flatMap((element) => Array.from(element.childNodes))
    .filter((node) => [node.TEXT_NODE, node.CDATA_SECTION_NODE]
      .includes(node.nodeType))
    .map((node) => blanked(node, records))
}

/**
 * Every element of top-level data as written, before the XSL validator
 * hollowed it, where the two namespace checks read the prefixes it spells:
 * a processor reads none of its values, but `document('')` may (#1316). What
 * a `use-when` excluded unfolds the same way (#1499).
 * @param {Array.<Element>} data - A copy of each top-level data element
 * @return {Array.<Element>} - Each one and every element under it
 */
const unfolded = function(data) {
  return data.flatMap(
    (top) => [top].concat(Array.from(top.getElementsByTagName('*'))),
  )
}

/**
 * What a document says outside its elements' names, read once for every
 * prefix it declares: the tokens of each expression, a text value template's
 * among them, and each attribute value but a namespace declaration with its
 * expressions blanked out, a QName-valued `mode` among them (#1041).
 * @param {Array.<object>} founds - The records `expressionsOf` yields
 * @param {Array.<Element>} elements - Every element of the document
 * @return {{streams: Array.<Array>, texts: Array.<string>}} - What to scan
 */
const readOf = function(founds, elements) {
  const records = recordsOf(founds)
  return {
    streams: founds.map((found) => parseOf(found).tokens),
    texts: elements.flatMap((element) => Array.from(element.attributes))
      .filter((attribute) => attribute.name !== 'xmlns' &&
        !attribute.name.startsWith('xmlns:'))
      .map((attribute) => blanked(attribute, records)),
  }
}

module.exports = {
  PROXY,
  audible,
  blanked,
  carried,
  documentary,
  extended,
  instructed,
  lineageOf,
  literal,
  named,
  qualifies,
  qualifying,
  quoted,
  readOf,
  recordsOf,
  rootsOf,
  scopesOf,
  spoken,
  unfolded,
  withheld,
  spelled,
}
