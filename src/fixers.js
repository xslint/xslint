/*
 * SPDX-FileCopyrightText: Copyright (c) 2025-2026 Max Trunnikov
 * SPDX-License-Identifier: MIT
 */

const {deletion, escaped, substitution} = require('./fixes')
const {KNOWN, XSLT} = require('./xsl-version')
const {chosen} = require('./selectors')
const {expressionsOf} = require('./attributes')
const {isValid, raised} = require('./syntax')
const {kinds} = require('./resources/checks.json')

/**
 * The version `missing-version-in-stylesheet` declares, the oldest this tool
 * knows. Nothing in the tree tells an element 3.0 introduced from one 2.0 did,
 * so the fix declares nothing on a stylesheet holding a newer construct and
 * leaves that version to its author (#1175).
 * @type {string}
 */
const OLDEST = KNOWN[0]

/**
 * The checks naming a construct a 1.0 processor refuses. Beside the grammar,
 * they are what the fix asks whether a stylesheet outgrows 1.0, so the fix
 * holds no list of constructs itself (#1071, #1175).
 * @type {Array.<string>}
 */
const NEWER = ['modern-construct-in-xslt-1', 'function-use-in-xslt-1']

/**
 * The node kinds character data is written in: a text node, and the CDATA
 * section that is a text node spelled another way. A census of what an element
 * holds counts both, and an edit wraps only the first — `nodeValue` for a
 * CDATA section omits its delimiters, so a substitution written by value would
 * land inside them (#993).
 * @type {{[kind: string]: number}}
 */
const CHARACTERS = {text: 3, cdata: 4}

/**
 * The attribute `using-disable-output-escaping` reports on, in the plain
 * spelling a document may also write `_disable-output-escaping` (#992).
 * @type {string}
 */
const ESCAPING = 'disable-output-escaping'

/**
 * Text a deletion emits unchanged: no character a serializer escapes — both
 * xsltproc and Saxon write `&`, `<` and `>` as references where the attribute
 * is gone, under the xml method and the html one alike, and Saxon's html one
 * writes a no-break space as `&nbsp;` — and no brace, which in a 3.0
 * stylesheet stands for a value the run supplies (#990).
 * @type {RegExp}
 */
const PLAIN = /^[^&<>{\u00A0]*$/

/**
 * Fix for `using-disable-output-escaping`: delete the attribute, in whichever
 * spelling the author wrote and the shadow where both stand (#992, #1114),
 * where the deletion emits what the stylesheet emitted with it. That is an
 * `xsl:text` spelling its own output, and never an `xsl:value-of`, whose value
 * the run supplies and whose escaping therefore always matters (#990).
 * @param {Element} node - The element carrying the attribute
 * @param {string} content - Raw source text of the file it stands in
 * @return {?object} - The fix, or nothing where the output would change
 */
const disableOutputEscaping = function(node, content) {
  let fix = undefined
  if (node.localName === 'text' && PLAIN.test(node.textContent)) {
    fix = deletion(
      node.getAttributeNode(`_${ESCAPING}`) ?? node.getAttributeNode(ESCAPING),
      content,
    )
  }
  return fix
}

/**
 * The stylesheet as the fix would leave it: a copy of its root, in a document
 * of its own, declaring 1.0 the way the fix writes it. A gate reads nothing on
 * a stylesheet declaring no version (#851), so the copy is what the checks
 * reporting a newer construct are asked about.
 * @param {Element} node - The root element of the stylesheet
 * @param {string} space - The namespace the version is in, empty for none
 * @param {string} spelled - The name the version is written under
 * @return {Document} - The copy
 */
const declared = function(node, space, spelled) {
  const twin = node.ownerDocument.implementation.createDocument('', '')
  twin.appendChild(twin.importNode(node, true))
    .setAttributeNS(space, spelled, OLDEST)
  return twin
}

/**
 * Whether a stylesheet declaring 1.0 holds a construct newer than that, as the
 * checks reporting one would read it: an element `NEWER` names, or an
 * expression only a later version admits. A construct none of them knows,
 * `xsl:iterate` for one, goes unseen here as well (#1071).
 * @param {Document} twin - The stylesheet, declaring 1.0
 * @return {boolean} - True when 1.0 cannot hold what it carries
 */
const outgrown = function(twin) {
  return NEWER.some(
    (name) => chosen(twin, kinds.xpath[name].xpath).length > 0,
  ) || expressionsOf(twin).some((found) => !isValid(found) && raised(found))
}

/**
 * Fix for `missing-version-in-stylesheet`: declare 1.0 right after the element
 * name, where the stylesheet holds nothing newer (#1175). The attribute follows
 * the root's *namespace*, never its name — an XSLT element takes a plain
 * `version`, a simplified stylesheet the namespaced one under the prefix it
 * reads — or a second version would land on `xsl:package` (#608).
 * @param {Element} node - The root element of the stylesheet
 * @return {?object} - The fix, or nothing when none can be spelled
 */
const missingVersion = function(node) {
  let spelled = 'version'
  let space = ''
  if (node.namespaceURI !== XSLT) {
    spelled = ''
    space = XSLT
    const prefix = node.lookupPrefix(XSLT)
    if (prefix) {
      spelled = `${prefix}:version`
    }
  }
  let fix = undefined
  if (spelled && !outgrown(declared(node, space, spelled))) {
    fix = {
      line: node.lineNumber,
      col: node.columnNumber + node.nodeName.length + 1,
      value: '',
      replacement: ` ${spelled}="${OLDEST}"`,
    }
  }
  return fix
}

/**
 * Fix for `mode-or-priority-without-match`: delete the orphan attribute, in
 * whichever of its two spellings the author wrote. It is one of two
 * corrections the rule offers (the other is adding `match`), which is why the
 * check declares it a suggestion, and only where exactly one of them stands
 * can a single deletion resolve the defect.
 * @param {Element} node - The `xsl:template` element
 * @param {string} content - Raw source text of the file it stands in
 * @return {?object} - The fix, or null
 */
const modeOrPriority = function(node, content) {
  const present = ['mode', '_mode', 'priority', '_priority']
    .filter((name) => node.hasAttribute(name))
  let fix = null
  if (present.length === 1) {
    fix = deletion(node.getAttributeNode(present[0]), content)
  }
  return fix
}

/**
 * Fix for `incorrect-use-of-boolean-constants`: replace the string literal
 * test `'true'`/`'false'` with the boolean `true()`/`false()`. The check
 * declares it a suggestion, the rewrite changing the test's truth value —
 * which is the point. It rewrites the spelling the check read, the shadow
 * where one stands and the plain one otherwise (#997, #1114).
 * @param {Element} node - The `xsl:if`/`xsl:when` element
 * @param {string} content - Raw source text of the file it stands in
 * @return {object} - The fix
 */
const booleanConstant = function(node, content) {
  let test = node.getAttributeNode('test')
  if (node.hasAttribute('_test')) {
    test = node.getAttributeNode('_test')
  }
  let constant = 'false()'
  if (test.value.includes('true')) {
    constant = 'true()'
  }
  return substitution(test, constant, content)
}

/**
 * Fix for `text-outside-xsl-text`: wrap the literal text in `xsl:text`, under
 * the prefix the document binds to XSLT and withheld where it binds none, the
 * way `missingVersion` reads one (#976). One edit resolves the defect only
 * where it holds one text node and no CDATA section, even a blank one, which
 * left outside the wrap is stripped rather than merged into the text (#993).
 * @param {Element} node - The instruction element holding the loose text
 * @return {?object} - The fix, or null
 */
const textOutsideXslText = function(node) {
  const held = Array.from(node.childNodes).filter(
    (child) => child.nodeType === CHARACTERS.cdata ||
      child.nodeType === CHARACTERS.text && child.nodeValue.trim() !== '',
  )
  const prefix = node.lookupPrefix(XSLT)
  let fix = null
  if (held.length === 1 && held[0].nodeType === CHARACTERS.text && prefix) {
    fix = {
      line: held[0].lineNumber,
      col: held[0].columnNumber,
      value: held[0].nodeValue,
      replacement:
        [
          `<${prefix}:text>${escaped(held[0].nodeValue)}`,
          `</${prefix}:text>`,
        ].join(''),
    }
  }
  return fix
}

/**
 * Fix for `variable-or-param-with-select-and-content`: delete the `@select`,
 * in whichever of its two spellings the author wrote, leaving the body as the
 * only value. It is one of the two corrections the rule offers — dropping the
 * body is structural, so no single edit expresses it — and the body binds a
 * tree where the expression bound its own type.
 * @param {Element} node - The variable-binding element
 * @param {string} content - Raw source text of the file it stands in
 * @return {?object} - The fix, or null
 */
const selectAndContent = function(node, content) {
  const present = ['select', '_select'].filter((name) => node.hasAttribute(name))
  let fix = null
  if (present.length === 1) {
    fix = deletion(node.getAttributeNode(present[0]), content)
  }
  return fix
}

/**
 * Fix builders for declarative Xpath checks, keyed by check name. The per-file
 * linter attaches the fix a builder returns to the defect it found, so a rule
 * stays declarative while carrying a fix; a builder returns null when one edit
 * cannot resolve the defect. Each is handed the raw source, a builder that
 * cuts an attribute reading the span from the text (#594).
 * @type {{[check: string]: function(Node, string): ?object}}
 */
const FIXERS = {
  'using-disable-output-escaping': disableOutputEscaping,
  'missing-version-in-stylesheet': missingVersion,
  'mode-or-priority-without-match': modeOrPriority,
  'incorrect-use-of-boolean-constants': booleanConstant,
  'text-outside-xsl-text': textOutsideXslText,
  'variable-or-param-with-select-and-content': selectAndContent,
}

module.exports = {
  FIXERS,
}
