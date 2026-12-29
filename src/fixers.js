/*
 * SPDX-FileCopyrightText: Copyright (c) 2025-2026 Max Trunnikov
 * SPDX-License-Identifier: MIT
 */

const {deletion, escaped, substitution} = require('./fixes')
const {
  CONTENT, ELEMENTS, FUNCTIONS, KNOWN, LITERALS, XSLT,
  accepts, admits, required, rowsOf,
} = require('./xsl-version')
const {expressionsOf} = require('./attributes')
const {calls, gathered, isValid, raised, tokensOf} = require('./syntax')
const {holding} = require('./tree')
const {ENDINGS, character, offsetAt} = require('./source')
const {normalized} = require('./tokens')
const {STANDARD} = require('./xpath')

/**
 * The version `missing-version-in-stylesheet` declares, the oldest this tool
 * knows and the one whose vocabulary `src/xsl-version.js` holds whole, so a
 * stylesheet can be shown to use nothing newer. One that uses more gets no
 * fix: its author picks 2.0 or 3.0, which the tree cannot tell apart (#1175).
 * @type {string}
 */
const OLDEST = KNOWN[0]

/**
 * The first line ending a text spells, in any of the three spellings the
 * `ENDINGS` of `src/source.js` numbers lines by. Unlike that one it stops at
 * the first match, so asking it of a whole file costs no list of every ending.
 * @type {RegExp}
 */
const ENDING = new RegExp(ENDINGS.source)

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
 * The elements a version declared on the root would govern: the root and all
 * it holds, bar a literal result element declaring an `xsl:version` of its own
 * and what that holds, which XSLT 1.0 lets choose its own mode (§2.5). A
 * `version` on an XSLT element below the root is no attribute 1.0 defines.
 * @param {Element} element - The root, then each element below it
 * @return {Array.<Element>} - The elements it governs, itself first
 */
const governed = function(element) {
  return [element].concat(
    Array.from(element.childNodes).filter(
      (child) => child.nodeType === 1 && (
        child.namespaceURI === XSLT || !child.hasAttributeNS(XSLT, 'version')
      ),
    ).flatMap(governed),
  )
}

/**
 * The rows XSLT 1.0 writes an element's attributes in, and the namespace those
 * attributes stand in: none on an XSLT element, the XSLT namespace on a
 * literal result element (§2.1, §7.1.1). An XSLT element 1.0 does not define
 * has no row.
 * @param {Element} element - An element a declared 1.0 would govern
 * @return {{rows: Array.<object>, space: string}} - Its rows and namespace
 */
const defined = function(element) {
  let rows = rowsOf(LITERALS, OLDEST)
  let space = XSLT
  if (element.namespaceURI === XSLT) {
    rows = rowsOf(ELEMENTS, OLDEST)
      .filter((row) => Object.hasOwn(row, element.localName))
      .map((row) => row[element.localName])
    space = ''
  }
  return {rows, space}
}

/**
 * Whether an element carries what XSLT 1.0 does not define: an XSLT element
 * 1.0 lacks, or an attribute in the namespace `defined` gives that no row names
 * or whose value its row refuses. Whatever stands in another namespace is
 * result content or an extension, which 1.0 allows (§2.1, §14).
 * @param {Element} element - An element a declared 1.0 would govern
 * @return {boolean} - True when 1.0 leaves something it carries undefined
 */
const foreign = function(element) {
  const {rows, space} = defined(element)
  return rows.length === 0 || Array.from(element.attributes).some(
    (attribute) => (attribute.namespaceURI ?? '') === space && !rows.some(
      (row) => Object.hasOwn(row, attribute.localName) &&
        accepts(row[attribute.localName], attribute.value),
    ),
  )
}

/**
 * Whether an element lacks an attribute XSLT 1.0 requires of it (Appendix B),
 * such as the `select` of an `xsl:value-of`, which 2.0 made optional. The
 * root's `version` is the one the fix writes, so it never counts.
 * @param {Element} element - An element a declared 1.0 would govern
 * @param {Element} root - The root element of the stylesheet
 * @return {boolean} - True when a required attribute is missing
 */
const unmet = function(element, root) {
  const {rows, space} = defined(element)
  return rows.flatMap(
    (row) => Object.keys(row).filter((name) => required(row[name])),
  ).some(
    (name) => !element.hasAttributeNS(space, name) &&
      (element !== root || name !== 'version'),
  )
}

/**
 * Whether an XSLT element holds content where XSLT 1.0 has it empty: an
 * element, or text past the white space 1.0 strips from a stylesheet (§3.4).
 * A later version opened some of them, so an `xsl:apply-imports` holding an
 * `xsl:with-param` uses no name 1.0 lacks, and xsltproc refuses it all the
 * same.
 * @param {Element} element - An element a declared 1.0 would govern
 * @return {boolean} - True when 1.0 has it empty and it holds something
 */
const overfilled = function(element) {
  return element.namespaceURI === XSLT &&
    !rowsOf(CONTENT, OLDEST).flat().includes(element.localName) &&
    Array.from(element.childNodes).some(
      (child) => child.nodeType === 1 ||
        Object.values(CHARACTERS).includes(child.nodeType) &&
        normalized(child.nodeValue) !== '',
    )
}

/**
 * Whether a call names a function XPath 1.0 and XSLT 1.0 lack, or passes it a
 * number of arguments its prototype refuses. A prefixed name calls an
 * extension function, which 1.0 allows (§14.2), unless its namespace is one a
 * later version keeps functions in, which no 1.0 processor implements.
 * @param {{node: Node, expression: string, pattern: boolean}} found - Record
 * @param {object} call - A call of its tree
 * @return {boolean} - True when 1.0 has no such function
 */
const unknown = function(found, call) {
  const name = tokensOf(found, call)[0].value
  let refused = calls(
    found, call, name.slice(name.indexOf(':') + 1), Object.values(STANDARD),
  )
  if (!name.includes(':')) {
    refused = !rowsOf(FUNCTIONS, OLDEST).some(
      (row) => Object.hasOwn(row, name) &&
        admits(row[name], call.children.length),
    )
  }
  return refused
}

/**
 * Whether an expression is newer than 1.0, read at 1.0: syntax only a later
 * version parses, or a call `unknown` refuses. One no version parses is a
 * fault in the text, and declaring a version changes nothing about it.
 * @param {{node: Node, expression: string, pattern: boolean, version: string}}
 *  found - The expression, as `expressionsOf` yields it
 * @return {boolean} - True when 1.0 cannot read it
 */
const outdated = function(found) {
  const read = {...found, version: OLDEST}
  let newer = !isValid(read) && raised(read)
  if (isValid(read)) {
    newer = gathered(read, ['call']).some((call) => unknown(read, call))
  }
  return newer
}

/**
 * Whether what a declared 1.0 would govern uses anything XSLT 1.0 and XPath
 * 1.0 leave undefined, the root's own name included. A 1.0 processor refuses
 * such a name, or runs past it, or writes it out as text, whether or not any
 * check of the tree knows it (#1175).
 * @param {Element} node - The root element of the stylesheet
 * @return {boolean} - True when 1.0 cannot hold what it would govern
 */
const outgrown = function(node) {
  const held = new Set(governed(node))
  return [...held].some(
    (element) => foreign(element) || overfilled(element) ||
      unmet(element, node),
  ) || expressionsOf(node.ownerDocument).some(
    (found) => held.has(holding(found.node)) && outdated(found),
  )
}

/**
 * Fix for `missing-version-in-stylesheet`: declare 1.0 right after the element
 * name, where what it would govern uses nothing newer (#1175). The attribute
 * follows the root's *namespace*, never its name: an XSLT element takes a
 * plain `version`, a simplified stylesheet the namespaced one under the prefix
 * it reads (#608).
 * @param {Element} node - The root element of the stylesheet
 * @return {?object} - The fix, or nothing when none can be spelled
 */
const missingVersion = function(node) {
  let spelled = 'version'
  if (node.namespaceURI !== XSLT) {
    spelled = ''
    const prefix = node.lookupPrefix(XSLT)
    if (prefix) {
      spelled = `${prefix}:version`
    }
  }
  let fix = undefined
  if (spelled && !outgrown(node)) {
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
 * The line ending a text node spells first in the source, else the first the
 * file spells, else `\n`, which a line feed spelled as a character reference
 * takes as its own: the parser hands the node over with every ending, and
 * every `&#10;`, made `\n`, so a CRLF file came out with mixed endings (#1527).
 * @param {Node} text - The text node
 * @param {string} content - Raw source text of the file it stands in
 * @return {string} - The ending its source spells
 */
const ending = function(text, content) {
  const at = offsetAt(content, text.lineNumber, text.columnNumber)
  return [content.slice(at, content.indexOf('<', at)), content, '\n']
    .map((source) => source.match(ENDING))
    .find(Boolean)[0]
}

/**
 * The line ending each line feed of a text node's value spells in its source
 * span, in order. A line feed spelled as a character reference takes the
 * fallback `ending` gives, since the source types no ending there (#1527,
 * #1596).
 * @param {Node} text - The text node
 * @param {string} content - Raw source text of the file it stands in
 * @return {Array.<string>} - One ending per line feed of its value
 */
const endingsOf = function(text, content) {
  const at = offsetAt(content, text.lineNumber, text.columnNumber)
  const stop = content.indexOf('<', at)
  const fallback = ending(text, content)
  const found = []
  let raw = at
  while (raw < stop) {
    const [char, next] = character(content, raw)
    if (char === '\n') {
      let spelled = fallback
      if (content[raw] !== '&') {
        spelled = content.slice(raw, next)
      }
      found.push(spelled)
    }
    raw = next
  }
  return found
}

/**
 * Fix for `text-outside-xsl-text`: wrap the literal text in `xsl:text`, under
 * the prefix the document binds to XSLT and withheld where it binds none, the
 * way `missingVersion` reads one (#976). One edit resolves the defect only
 * where it holds one text node and no CDATA section, even a blank one, which
 * left outside the wrap is stripped rather than merged into the text (#993).
 * @param {Element} node - The instruction element holding the loose text
 * @param {string} content - Raw source text of the file it stands in
 * @return {?object} - The fix, or null
 */
const textOutsideXslText = function(node, content) {
  const held = Array.from(node.childNodes).filter(
    (child) => child.nodeType === CHARACTERS.cdata ||
      child.nodeType === CHARACTERS.text && child.nodeValue.trim() !== '',
  )
  const prefix = node.lookupPrefix(XSLT)
  let fix = null
  if (held.length === 1 && held[0].nodeType === CHARACTERS.text && prefix) {
    const lines = escaped(held[0].nodeValue).split('\n')
    const breaks = endingsOf(held[0], content)
    fix = {
      line: held[0].lineNumber,
      col: held[0].columnNumber,
      value: held[0].nodeValue,
      replacement:
        [
          `<${prefix}:text>`,
          lines.map(
            (line, index) => line + (breaks[index] ?? ''),
          ).join(''),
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
