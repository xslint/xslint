/*
 * SPDX-FileCopyrightText: Copyright (c) 2025-2026 Max Trunnikov
 * SPDX-License-Identifier: MIT
 */

/*
 * `xmlFromString` reads a document the way a processor does where
 * `@xmldom/xmldom` will not. That parser resolves no entity, so `expand` puts
 * each one's replacement where the reference stands, parsed as the markup it
 * spells in the namespaces in scope there (#984); a reference no declaration
 * was reached for is dropped rather than reported as its own name. Nothing an
 * entity brought is written in the file, so `unwritten` places its defect at
 * the reference and withholds every fix on it (#1010). Well-formedness is
 * `forbidden`'s question rather than the parser's: xmldom repairs an unquoted
 * attribute (#574), misreads a dotted entity name (#877), and accepts a stray
 * `&` or `]]>` in silence (#691).
 */

const fs = require('fs')
const path = require('path')
const {DOMParser} = require('@xmldom/xmldom')
const {GAP, NAMING} = require('./tokens')
const {contentsOf, decoded} = require('./encoding')
const {
  NAMED, character, chartered, complaint, contraband, generalsIn, genuine,
  outlawed, parted, stretch, systemsIn,
} = require('./source')
const {delimited, escaped} = require('./fixes')

/**
 * A reference to a general entity, `&name;`, as it survives in a parsed value.
 * @type {RegExp}
 */
const REFERENCE = new RegExp(`&(${NAMING});`, 'gu')

/**
 * The names of the general entities a text references.
 * @param {string} text - Replacement text, or any value spelling references
 * @return {Array.<string>} - Every name referenced, in order
 */
const referenced = function(text) {
  return Array.from(text.matchAll(REFERENCE), (match) => match[1])
}

/**
 * Whether a declared entity reaches itself through the replacement texts of
 * the entities it names, which XML forbids and no expansion ever finishes.
 * @param {string} name - Declared entity name
 * @param {Map.<string, string>} entities - Declared entity values
 * @return {boolean} - True when a chain of its references comes back to it
 */
const circular = function(name, entities) {
  const seen = new Set()
  let pending = referenced(entities.get(name))
  while (pending.length > 0 && !seen.has(name)) {
    const next = pending.pop()
    if (entities.has(next) && !seen.has(next)) {
      seen.add(next)
      pending = pending.concat(referenced(entities.get(next)))
    }
  }
  return seen.has(name)
}

/**
 * The most characters a resolved entity value may hold. DocBook-XSL's largest
 * is `lowercase` at 3720, and TEI and DITA-OT declare none, so this stands
 * some seventeen times above any value the corpora hold, while ten entities
 * each naming the one before ten times stop here and not at 10^9 (#1044).
 * @type {number}
 */
const CEILING = 65536

/**
 * The most characters the entities of one document may add to it. DocBook's
 * `fo/autoidx.xsl` gains 189,859 from 270 references, the most any stylesheet
 * of the corpora gains, so this stands five times above it, while two thousand
 * references each resolving near `CEILING` stop here rather than at 10^8
 * (#1044).
 * @type {number}
 */
const DOCUMENT = 2 ** 20

/**
 * What one declared entity resolves to, each reference to another declared
 * entity replaced by that one's resolution, remembered in `done`. A reference
 * to a name in `cyclic` stays standing, so the walk never comes back round,
 * and a name whose resolution would pass `CEILING` resolves to its own
 * reference, measured before a character of it is joined.
 * @param {string} name - Declared entity name
 * @param {Map.<string, string>} entities - Declared entity values
 * @param {Set.<string>} cyclic - Names reaching themselves
 * @param {Map.<string, string>} done - Resolutions already taken
 * @return {string} - Its replacement text with nothing left to expand
 */
const resolution = function(name, entities, cyclic, done) {
  if (!done.has(name)) {
    const pieces = entities.get(name).split(REFERENCE).map((piece, index) => {
      let text = piece
      if (index % 2 === 1) {
        text = `&${piece};`
      }
      if (index % 2 === 1 && entities.has(piece) && !cyclic.has(piece)) {
        text = resolution(piece, entities, cyclic, done)
      }
      return text
    })
    let text = `&${name};`
    if (pieces.reduce((sum, piece) => sum + piece.length, 0) <= CEILING) {
      text = pieces.join('')
    }
    done.set(name, text)
  }
  return done.get(name)
}

/**
 * The declared values with every reference to another declared entity
 * replaced by what that one resolves to, until nothing is left to expand, the
 * way XML reads a replacement text again (#1044). A name reaching itself is
 * unresolved: its references stay standing, so the rest form no cycle.
 * @param {Map.<string, string>} entities - Declared entity values
 * @return {Map.<string, string>} - The same names, their values resolved
 */
const resolved = function(entities) {
  const cyclic = new Set(
    [...entities.keys()].filter((name) => circular(name, entities)))
  const done = new Map()
  return new Map([...entities.keys()].map(
    (name) => [name, resolution(name, entities, cyclic, done)]))
}

/**
 * The general entities the given source declares in its internal DTD subset,
 * or in the files its parameter entities bring in, mapped to their
 * replacement text, resolved. `@xmldom/xmldom` never expands them, so a
 * reference stays literal in the parsed value. `generalsIn` says which
 * declaration binds a name.
 * @param {string} str - XML source
 * @param {Map.<string, string>} subsets - System literals to the text they name
 * @return {Map.<string, string>} - Declared entity names to their values
 */
const declaredEntities = function(str, subsets) {
  return resolved(generalsIn(str, (literal) => subsets.get(literal) ?? ''))
}

/**
 * The files the external parameter entities of a stylesheet name, read
 * relative to it by the system literal of the declaration binding each, which
 * DocBook-XSL needs (#1010, #1559). A file that is not there is left out, and
 * so is one the run cannot open (#1503) or decode (#1445), with a warning.
 * @param {string} file - Path of the stylesheet
 * @param {string} str - XML source
 * @return {Map.<string, string>} - System literals to the text they name
 */
const subsetsOf = function(file, str) {
  return new Map(
    [...systemsIn(str).values()]
      .map((literal) => [literal, path.resolve(path.dirname(file), literal)])
      .filter(([, whole]) => fs.existsSync(whole) &&
        fs.statSync(whole).isFile())
      .flatMap(([literal, whole]) => contentsOf(whole).map(
        (text) => [literal, text],
      )),
  )
}

/**
 * Whether the source reaches for an external DTD — a `SYSTEM` or `PUBLIC`
 * identifier, or a parameter entity — whose entity declarations we never read.
 * When it does, an unresolved entity is not evidence of a malformed document:
 * the entity may well be declared in the DTD we did not load.
 * @param {string} str - XML source
 * @return {boolean} - True when an external subset is in play
 */
const external = function(str) {
  return new RegExp(`<!ENTITY${GAP}+%`).test(str) ||
    /<!DOCTYPE[^>[]*\b(?:SYSTEM|PUBLIC)\b/.test(str)
}

/**
 * Every complaint `@xmldom/xmldom` raises about an entity reference, none of
 * which it repairs. Its pre-scan reads a name as `\w+`, narrower than XML's
 * `Name`, so a well declared `&sc.name;` earns the second of these — and it
 * resolves no entity for us either way, so whether a reference is legal is
 * `forbidden`'s question rather than its (#877).
 * @type {Array.<string>}
 */
const ENTITIES = [
  'entity not found:',
  'EntityRef: expecting ;',
  'entity not matching Reference production:',
]

/**
 * The refusal `@xmldom/xmldom` raises for a prefix no declaration in scope
 * binds, `xmlns` on an element among them. Its other namespace refusals are
 * a declaration binding a reserved prefix wrongly, which declaring more
 * cannot repair, so they stay syntax faults (#1019).
 * @type {string}
 */
const UNBOUND = 'NamespaceError: prefix is non-null and namespace is null'

/**
 * The one warning `@xmldom/xmldom` raises over a text XML allows: a U+FFFD in
 * it, which stands only where the file writes one, a byte its encoding cannot
 * read being a surrogate or a refusal instead. Its other warnings are
 * attribute faults it repairs (#574), so the level alone cannot pass this
 * one, and only its message, matched whole, tells it apart (#1547).
 * @type {string}
 */
const REPLACED = 'Unicode replacement character detected, source encoding issues?'

/**
 * What a document nothing is wrong with earns: no reason at all.
 * @type {{reason: string, line: number, pos: number, namespace: boolean}}
 */
const SOUND = {reason: '', line: 1, pos: 1, namespace: false}

/**
 * A refusal of a document, carrying where it stands and whether the fault is a
 * prefix nothing binds rather than a syntax error, so a report names the place
 * and the remedy the parser saw rather than the opening of the file (#1019).
 * @param {object} fault - Why the document is refused, where, and whether the
 *  fault is a namespace one
 * @return {Error} - The refusal to throw
 */
const refusal = function(fault) {
  return Object.assign(new Error(fault.reason), fault)
}

/**
 * Where the parser stands when it complains. `@xmldom/xmldom` counts a
 * document holding no element as line zero with no column, and a report
 * stands on a line and column that exist.
 * @param {{lineNumber: number, columnNumber: number}} locator - Parser position
 * @return {{line: number, pos: number}} - Where the complaint stands
 */
const located = function(locator) {
  return {line: locator.lineNumber || 1, pos: locator.columnNumber || 1}
}

/**
 * The document XML text spells, refusing it on any complaint the parser makes,
 * the recoverable ones included (#574), but an entity complaint `ENTITIES`
 * names and the warning `REPLACED` names. The parser rethrows what its handler
 * raises as a message of its own, so the first complaint is kept aside and
 * thrown once the parse gives up, where it stood (#1019).
 * @param {string} text - XML as string
 * @param {function(object): {line: number, pos: number}} where - Where a
 *  complaint stands, given the parser's locator
 * @return {Document} - Parsed XML as Document
 */
const documentOf = function(text, where = located) {
  let fault = SOUND
  let doc
  try {
    doc = new DOMParser({
      onError: (level, message, context) => {
        const reason = message.trim()
        if (!ENTITIES.some((one) => reason.startsWith(one)) &&
          !(level === 'warning' && reason === REPLACED)) {
          fault = {
            reason: reason, ...where(context.locator),
            namespace: reason.includes(UNBOUND),
          }
          throw new Error(reason)
        }
      },
    }).parseFromString(text, 'text/xml')
  } catch {
    throw refusal(fault)
  }
  return doc
}

/**
 * An attribute declaring a namespace, in either spelling XML gives it.
 * @type {RegExp}
 */
const BINDS = /^xmlns(?::|$)/

/**
 * The element an entity's replacement text is read inside, whose name may
 * stand nowhere in what comes out of it.
 * @type {string}
 */
const HOST = 'xslint'

/**
 * The namespace declarations in force at a node, spelled as the attributes an
 * element carries. An entity's replacement text names its prefixes as the
 * point referencing it binds them, so markup read without those is markup in
 * the wrong namespace or in none.
 * @param {Node} node - Node the replacement text stands at
 * @return {string} - Declarations, each ready to follow an element name
 */
const scoped = function(node) {
  const seen = new Map()
  for (let up = node; up; up = up.parentNode) {
    for (let at = 0; up.attributes && at < up.attributes.length; at++) {
      const one = up.attributes.item(at)
      if (BINDS.test(one.name) && !seen.has(one.name)) {
        seen.set(one.name, one.value)
      }
    }
  }
  return [...seen]
    .map(([name, value]) => ` ${name}="${delimited(value, '"')}"`)
    .join('')
}

/**
 * Whether a value may grow by so many characters, neither passing `CEILING`
 * itself nor taking the document past what it may still gain. A reference
 * whose replacement would pass either stays standing, the way one whose
 * resolution passes `CEILING` does, so the bound stands where the text is
 * built rather than on each resolution alone (#1044).
 * @param {number} growth - Characters the value would gain
 * @param {number} left - Characters the document may still gain
 * @return {boolean} - True when neither bound is passed
 */
const affordable = function(growth, left) {
  return growth <= Math.min(CEILING, left)
}

/**
 * A value with every reference to a declared entity replaced by its
 * replacement text, unless `affordable` leaves it standing or the source
 * escapes its `&`, and the span each replacement takes in the value it builds.
 * @param {string} value - The value, its references literal
 * @param {Map.<string, string>} entities - Declared entity values
 * @param {number} left - Characters the document may still gain
 * @param {Set.<number>} opens - Offsets where a reference the source spells
 *  opens, or every one where the value is the literal the source spells
 * @return {{value: string, spans: Array.<Array.<number>>, grown: number,
 *  held: boolean}} - The value, its spans, its gain, whether a reference stands
 */
const substituted = function(value, entities, left, opens = undefined) {
  const spans = []
  let grown = 0
  let held = false
  const built = value.replace(REFERENCE, (whole, name, index) => {
    let text = whole
    const spelt = opens?.has(index) ?? true
    const growth = (entities.get(name) ?? whole).length - whole.length
    if (spelt && entities.has(name) && affordable(grown + growth, left)) {
      text = entities.get(name)
      spans.push([index + grown, text.length])
      grown += growth
    }
    held = held || (spelt && referenced(text).length > 0)
    return text
  })
  return {value: built, spans: spans, grown: grown, held: held}
}

/**
 * The text a node holds as a parser must read it: a declared entity stands for
 * its replacement text, which is markup where it spells one, a reference this
 * run reached no declaration for stands for the content nobody read, and every
 * character around them is escaped rather than parsed a second time.
 * @param {string} value - The node's parsed value
 * @param {Map.<string, string>} entities - Declared entity values
 * @param {Set.<number>} opens - Offsets where a reference the source spells
 *  opens
 * @param {number} left - Characters the document may still gain
 * @return {{text: string, grown: number, held: boolean}} - The value as
 *   markup, what replacements added, and whether a reference stands (#1573)
 */
const markup = function(value, entities, opens, left) {
  let built = ''
  let at = 0
  let grown = 0
  let held = false
  for (const match of value.matchAll(REFERENCE)) {
    built += escaped(value.slice(at, match.index))
    const spelt = opens.has(match.index)
    const growth = (entities.get(match[1]) ?? '').length - match[0].length
    if (spelt && entities.has(match[1]) && affordable(grown + growth, left)) {
      built += entities.get(match[1])
      grown += growth
      held = held || referenced(entities.get(match[1]))
        .some((name) => !Object.hasOwn(NAMED, name))
    } else if (entities.has(match[1]) || !spelt) {
      built += escaped(match[0])
      held = held || spelt
    }
    at = match.index + match[0].length
  }
  return {text: `${built}${escaped(value.slice(at))}`, grown: grown, held: held}
}

/**
 * Every node an entity reference brought, which is every node standing
 * nowhere in the file that holds it: the reference is what the source spells
 * there, so a walk over the raw text answers about the reference and a fix
 * written at that place would put the replacement where the `&` stands (#984).
 * @type {WeakSet.<Node>}
 */
const BROUGHT = new WeakSet()

/**
 * Every attribute an entity wrote part of the value of, mapped to the spans of
 * that value each replacement text fills, as an offset and a width. The rest
 * of the value is what the source spells, so an offset outside every span
 * still has a place in the file, where one inside a span has only the `&`.
 * @type {WeakMap.<Node, Array.<Array.<number>>>}
 */
const WRITTEN = new WeakMap()

/**
 * Every node of the file `expand` leaves holding a reference the source spells.
 * @type {WeakSet.<Node>}
 */
const UNRESOLVED = new WeakSet()

/**
 * Whether an entity brought the node whole, so that no line of its file spells
 * any of it and its place is where the reference stands.
 * @param {Node} node - Node to weigh
 * @return {boolean} - True when an entity's markup made it
 */
const brought = function(node) {
  return BROUGHT.has(node)
}

/**
 * Whether a reference undeclared, reaching itself or past the cap stands in the
 * node: one `expand` left there, or any in the text of a node entities brought.
 * `&amp;x;` spells none, so its `&x;` leaves a node of the file out (#1573).
 * @param {Node} node - An attribute or a text node
 * @return {boolean} - True when a reference stands in it
 */
const unresolved = function(node) {
  return UNRESOLVED.has(node) ||
    (brought(node) && referenced(node.nodeValue).length > 0)
}

/**
 * Whether a node is one no line of its file spells whole, an entity having
 * brought it or written part of its value, or an element carrying such an
 * attribute. A fix computed from its value would be written where the source
 * spells a reference, so none is offered on it.
 * @param {Node} node - Node to weigh
 * @return {boolean} - True when an entity brought it or wrote into it
 */
const unwritten = function(node) {
  return brought(node) || WRITTEN.has(node) ||
    Array.from(node.attributes ?? []).some((one) => WRITTEN.has(one))
}

/**
 * The offset into a node's value, counted the way the source spells it: each
 * reference an entity replaced is one character there, however wide its
 * replacement, and an offset inside a replacement stands at its `&` (#1010).
 * @param {Node} node - Node whose value the offset is into
 * @param {number} offset - Offset into the parsed value
 * @return {number} - Decoded characters the source spells before that point
 */
const spelledAt = function(node, offset) {
  let at = offset
  for (const [from, width] of WRITTEN.get(node) ?? []) {
    if (from < offset) {
      at -= Math.min(width - 1, offset - from)
    }
  }
  return at
}

/**
 * Every text node a character reference spells a line feed in, mapped to the
 * offsets into its value of each such line feed. The parser decodes `&#10;`
 * into the line feed a typed break leaves, so only the source tells the two
 * apart (#1551).
 * @type {WeakMap.<Node, Array.<number>>}
 */
const FEEDS = new WeakMap()

/**
 * The offsets into a text node's value of the line feeds a character
 * reference spells there, none where the source types every one.
 * @param {Node} node - A text node
 * @return {Array.<number>} - Offsets into its value, in order
 */
const feedsOf = function(node) {
  return FEEDS.get(node) ?? []
}

/**
 * The offsets into a value of the line feeds the source it was read from
 * spells as a character reference. A source holding an entity reference
 * decodes to something other than the value, its replacement being no
 * character a walk of the raw text reads, and so spells none.
 * @param {string} source - The run of source a text node spans
 * @param {string} value - The value the parser read from it
 * @return {Array.<number>} - Offsets into the value, in order
 */
const spelling = function(source, value) {
  const read = []
  let offsets = []
  let width = 0
  for (let at = 0; at < source.length;) {
    const [char, next] = character(source, at)
    if (char === '\n' && source[at] === '&') {
      offsets = offsets.concat([width])
    }
    read.push(char)
    width += char?.length ?? 0
    at = next
  }
  let found = []
  if (read.join('') === value) {
    found = offsets
  }
  return found
}

/**
 * Record, for every text node of the subtree whose value holds a line feed
 * and whose source holds a character reference, the line feeds a reference
 * spells in its value.
 * @param {Node} node - Node whose subtree to read
 * @param {string} str - XML source
 */
const fed = function(node, str) {
  for (let kid = node.firstChild; kid; kid = kid.nextSibling) {
    if (kid.nodeType === 3 && kid.nodeValue.includes('\n')) {
      const run = stretch(str, kid, true)
      const source = str.slice(run.at, str.indexOf(run.stop, run.at))
      if (source.includes('&#')) {
        FEEDS.set(kid, spelling(source, kid.nodeValue))
      }
    } else if (kid.nodeType === 1) {
      fed(kid, str)
    }
  }
}

/**
 * The node put in place of another, standing where it stands in the file, as
 * brought, written or left unresolved by an entity as the other is (#1316).
 * @param {Node} node - Node to place
 * @param {Node} at - Node it stands in for
 * @return {Node} - The same node, placed
 */
const twinned = function(node, at) {
  node.lineNumber = at.lineNumber
  node.columnNumber = at.columnNumber
  if (BROUGHT.has(at)) {
    BROUGHT.add(node)
  }
  if (WRITTEN.has(at)) {
    WRITTEN.set(node, WRITTEN.get(at))
  }
  if (UNRESOLVED.has(at)) {
    UNRESOLVED.add(node)
  }
  return node
}

/**
 * The node, and everything under it, standing where the reference stood. An
 * entity's markup has one place in the file whatever it spells, so the nodes
 * it makes answer for that place rather than for an offset into a replacement
 * text no line of the document holds.
 * @param {Node} node - Node to place
 * @param {Node} at - Node whose place it takes
 * @return {Node} - The same node, placed
 */
const placed = function(node, at) {
  BROUGHT.add(node)
  node.lineNumber = at.lineNumber
  node.columnNumber = at.columnNumber
  for (let index = 0; node.attributes && index < node.attributes.length;
    index++) {
    placed(node.attributes.item(index), at)
  }
  for (let kid = node.firstChild; kid; kid = kid.nextSibling) {
    placed(kid, at)
  }
  return node
}

/**
 * The nodes a text node's markup spells, adopted into the document standing
 * around it. Reading them is a parse of its own, so a replacement text that is
 * not well-formed content faults here as it would have faulted in place.
 * @param {string} text - The value as markup
 * @param {Node} at - Text node the markup stands at
 * @return {Array.<Node>} - What stands there once it is read
 */
const grafted = function(text, at) {
  const nodes = []
  const doc = documentOf(
    `<${HOST}${scoped(at)}>${text}</${HOST}>`,
    () => ({line: at.lineNumber, pos: at.columnNumber}),
  )
  for (let kid = doc.documentElement.firstChild; kid; kid = kid.nextSibling) {
    nodes.push(placed(at.ownerDocument.importNode(kid, true), at))
  }
  return nodes
}

/**
 * Put what a text node's references stand for where the text node stands. A
 * replacement text of characters alone leaves one text node, which keeps its
 * own place rather than being swapped for an equal; anything else is markup,
 * and a node reading as nothing at all leaves no text behind to be reported as
 * loose.
 * @param {Node} text - Text node holding at least one reference
 * @param {Map.<string, string>} entities - Declared entity values
 * @param {string} str - XML source
 * @param {number} left - Characters the document may still gain
 * @return {number} - Characters the document may gain after it
 */
const standing = function(text, entities, str, left) {
  const {text: built, grown, held} = markup(
    text.nodeValue, entities, genuine(str, text, true), left)
  const nodes = grafted(built, text)
  if (nodes.length === 1 && nodes[0].nodeType === 3) {
    text.nodeValue = nodes[0].nodeValue
  } else {
    for (const node of nodes) {
      text.parentNode.insertBefore(node, text)
    }
    text.parentNode.removeChild(text)
  }
  if (held) {
    UNRESOLVED.add(text)
  }
  return left - grown
}

/**
 * Replace every reference to a declared entity in the subtree with what it
 * stands for, in place. `@xmldom/xmldom` leaves the reference literal, so an
 * expression or text that uses one would otherwise read `&lowercase;` rather
 * than its replacement, and what an entity brings takes the place of the
 * reference that brought it, unless `affordable` leaves it standing.
 * @param {Node} node - Node whose subtree to repair
 * @param {Map.<string, string>} entities - Declared entity values
 * @param {string} str - XML source
 * @param {number} left - Characters the document may still gain
 * @return {number} - Characters the document may gain after this subtree
 */
const expand = function(node, entities, str, left) {
  let rest = left
  if (node.nodeType === 2 && node.nodeValue.includes('&')) {
    const {value, spans, grown, held} = substituted(
      node.nodeValue, entities, rest, genuine(str, node, false))
    if (spans.length > 0) {
      WRITTEN.set(node, spans)
    }
    if (held) {
      UNRESOLVED.add(node)
    }
    node.nodeValue = value
    node.value = value
    rest -= grown
  }
  if (node.attributes) {
    for (let index = 0; index < node.attributes.length; index++) {
      rest = expand(node.attributes.item(index), entities, str, rest)
    }
  }
  const kids = []
  for (let kid = node.firstChild; kid; kid = kid.nextSibling) {
    kids.push(kid)
  }
  for (const kid of kids) {
    if (kid.nodeType === 3 && kid.nodeValue.includes('&')) {
      rest = standing(kid, entities, str, rest)
    } else if (kid.nodeType === 1) {
      rest = expand(kid, entities, str, rest)
    }
  }
  return rest
}

/**
 * The directories a walk never opens, whatever it was asked for. Neither holds
 * a stylesheet anybody wrote and between them they hold 445,643 of the 482,562
 * entries a walk over this repository's own checkout visits, so the floor is
 * the walk's own rather than a question every caller has to remember to put
 * (#923).
 * @type {Array.<string>}
 */
const SEALED = ['.git', 'node_modules']

/**
 * What a walk refuses when its caller names nothing.
 * @return {boolean} - False, no directory being refused
 */
const none = function() {
  return false
}

/**
 * Whether a directory is one the walk leaves shut: named on the floor it keeps
 * whatever it was asked, or turned down by the caller's own question.
 * @param {string} dir - Absolute path of a directory
 * @param {function(string): boolean} refuses - What the caller turns down
 * @return {boolean} - True when it must not be opened
 */
const sealed = function(dir, refuses) {
  return SEALED.includes(path.basename(dir)) || refuses(dir)
}

/**
 * What a walk does with a directory it may not list when its caller names
 * nothing: it gives up, so no script over the source tree builds from a part.
 * @param {string} dir - Absolute path of the directory
 * @param {Error} error - What listing it threw
 */
const thrown = function(dir, error) {
  throw error
}

/**
 * Every file under a directory, recursively, in the order the entries are read
 * and with each directory's own files standing where the directory does. The
 * subtree is joined on with `flatMap` rather than spread into a `push`, which
 * killed a run over 768,731 files (#758), and a sealed directory is never
 * opened at all rather than read and dropped after (#923).
 * @param {string} dir - Directory path
 * @param {function(string): boolean} refuses - Whether a directory is one this
 *  caller wants left shut, asked of its absolute path before it is opened
 * @param {function(string, Error)} shut - What is done with a directory the
 *  system refuses to list, which then holds no file (#1525)
 * @return {Array.<string>} - Every file it holds, at any depth
 */
const allFilesFrom = function(dir, refuses = none, shut = thrown) {
  let entries = []
  try {
    entries = fs.readdirSync(dir, {withFileTypes: true})
  } catch (error) {
    shut(dir, error)
  }
  return entries.flatMap((entry) => {
    const whole = path.resolve(dir, entry.name)
    let found = [whole]
    if (entry.isDirectory() && sealed(whole, refuses)) {
      found = []
    } else if (entry.isDirectory()) {
      found = allFilesFrom(whole, refuses, shut)
    }
    return found
  })
}

/**
 * Read file content and parse it.
 * @param {string} type - Type of document
 * @param {function(string): *} fromString - Parser from string
 * @return {function(string): *} - Function that checks file and parses it
 */
const fromFile = function(type, fromString) {
  return function(path) {
    if (!fs.existsSync(path)) {
      throw new Error(`${type} file ${path} does not exist, can't parse`)
    }
    if (fs.statSync(path).isDirectory()) {
      throw new Error(`${type} file ${path} is directory, can't parse`)
    }
    return fromString(decoded(path))
  }
}

/**
 * A reference as it must be spelled where one opens: a named entity, whose
 * name is captured first, or a decimal or hexadecimal character reference,
 * captured second. An `&` may stand nowhere else, so one this does not match
 * at is a well-formedness error, and a name it captures is one the document
 * must reach an entity by.
 * @type {RegExp}
 */
const OPENS = new RegExp(`^&(?:(${NAMING})|(#[0-9]+|#x[0-9A-Fa-f]+));`, 'u')

/**
 * The one string XML reserves outright: `]]>` marks the end of a CDATA section
 * and may stand nowhere else in character data, however the author meant it.
 * @type {string}
 */
const CLOSE = ']]>'

/**
 * Whether the document reaches an entity of that name: one of XML's five
 * predefined ones, one its internal subset declares, or any name at all where
 * an external subset nobody read is in play.
 * @param {string} name - The name a reference spells
 * @param {Map.<string, string>} entities - Entities declared inline
 * @param {boolean} loose - Whether an external subset is in play
 * @return {boolean} - True when a reference by that name resolves
 */
const entitled = function(name, entities, loose) {
  return loose || entities.has(name) || Object.hasOwn(NAMED, name)
}

/**
 * The complaint the sequence standing at that offset earns, or `SOUND`
 * when it earns none. `@xmldom/xmldom` lets four stand: a bare `&`, which it
 * rewrites to `&amp;` (#574), a reference to an entity nothing declares, one
 * to a character the document's XML version forbids (#1524), and a `]]>`
 * closing no section (#691), that last one content's alone.
 * @param {string} str - XML source
 * @param {number} at - Offset to weigh
 * @param {boolean} data - Whether the run is character data
 * @param {function(string): boolean} reaches - Whether a name resolves
 * @param {{version: string, referenced: RegExp}} charter - What the
 *  document's XML version keeps out behind a reference
 * @return {object} - The complaint, or `SOUND` when there is none
 */
const amiss = function(str, at, data, reaches, charter) {
  let found = SOUND
  if (str[at] === '&') {
    const opens = OPENS.exec(str.slice(at))
    if (!opens) {
      found = complaint(
        str, at, 'ampersand', 'opens no entity or character reference')
    } else if (opens[1] && !reaches(opens[1])) {
      found = complaint(
        str, at, `entity "${opens[1]}"`,
        'is declared nowhere this document reaches')
    } else if (opens[2] && outlawed(opens[2], charter)) {
      found = complaint(
        str, at, `reference "${opens[0]}"`,
        `names a character XML ${charter.version} forbids`)
    }
  } else if (data && str.startsWith(CLOSE, at)) {
    found = complaint(
      str, at, `"${CLOSE}"`, 'closes a CDATA section that never opened')
  }
  return found
}

/**
 * The complaint the run of source one node spans earns: an attribute value up
 * to the quote closing it, or a text node up to the `<` that ends it. Which of
 * the two decides whether a `]]>` standing there is forbidden at all, so the
 * kind is the caller's to say once rather than the loop's to ask per character.
 * @param {string} str - XML source
 * @param {Node} node - The attribute or text node spanning the run
 * @param {boolean} data - Whether the run is character data
 * @param {function(string): boolean} reaches - Whether a name resolves
 * @param {object} charter - What the document's XML version keeps out
 * @return {object} - The complaint, or `SOUND` when there is none
 */
const strayed = function(str, node, data, reaches, charter) {
  const run = stretch(str, node, data)
  let at = run.at
  let found = SOUND
  while (!found.reason && at < str.length && str[at] !== run.stop) {
    found = amiss(str, at, data, reaches, charter)
    at += 1
  }
  return found
}

/**
 * The complaint the first sequence a document must not hold earns, or `SOUND`
 * when it holds none. The runs are reached through the tree rather than
 * scanned out of the source, and by a pass of this function's own rather than
 * `walked`'s, which drops the namespace declarations (#691, #877).
 * @param {string} str - XML source
 * @param {Node} node - The document, or a node within it
 * @param {function(string): boolean} reaches - Whether a name resolves
 * @param {object} charter - What the document's XML version keeps out
 * @return {object} - The complaint, or `SOUND` when there is none
 */
const forbidden = function(str, node, reaches, charter) {
  let found = SOUND
  if (node.attributes) {
    for (let index = 0; !found.reason && index < node.attributes.length;
      index++) {
      found = strayed(
        str, node.attributes.item(index), false, reaches, charter)
    }
  }
  for (let kid = node.firstChild; !found.reason && kid; kid = kid.nextSibling) {
    if (kid.nodeType === 3) {
      found = strayed(str, kid, true, reaches, charter)
    } else if (kid.nodeType === 1) {
      found = forbidden(str, kid, reaches, charter)
    }
  }
  return found
}

/**
 * Parse XML from string. A byte order mark the text opens with is held aside
 * rather than parsed, `parted` saying why. The entities it declares are the
 * inline ones and those the files its external parameter entities name hold,
 * wherever the caller read one (#1010).
 * @param {string} str - XML as string
 * @param {Map.<string, string>} subsets - System literals to the text they name
 * @return {Document} - Parsed XML as Document
 */
const xmlFromString = function(str, subsets = new Map()) {
  const {text} = parted(str)
  const entities = declaredEntities(text, subsets)
  const loose = external(text)
  const charter = chartered(text)
  try {
    const found = contraband(
      text, charter, (literal) => subsets.get(literal) ?? '')
    if (found.at >= 0) {
      throw refusal(complaint(text, found.at, found.what, found.why))
    }
    const doc = documentOf(text)
    const refused = forbidden(
      text, doc, (name) => entitled(name, entities, loose), charter)
    if (refused.reason) {
      throw refusal(refused)
    }
    if (entities.size || loose) {
      expand(doc.documentElement, entities, text, DOCUMENT)
    }
    fed(doc.documentElement, text)
    return doc
  } catch (err) {
    throw refusal({
      reason: `Couldn't parse XML:\n${text}\n\nCause: ${err.reason}`,
      line: err.line, pos: err.pos, namespace: err.namespace,
    })
  }
}

/**
 * Parse YAML from string. The parser is required here rather than at the top,
 * because nothing on the linting path reads YAML any more — the checks arrive
 * as JSON — and loading it cost every run 17 ms for the sake of a config file
 * most runs do not have (#689).
 * @param {string} str - YAML as string
 * @return {any} - Parses YAML
 */
const yamlFromString = function(str) {
  let parsed
  try {
    parsed = require('yaml').parse(str)
  } catch (err) {
    throw new Error(
      `Couldn't parse YAML:\n${str}\n\nCause: ${err.message}`, {cause: err},
    )
  }
  return parsed
}

/**
 * A path as a glob reads it: relative to the directory the patterns resolve
 * against and in posix form, so what a pattern is matched against says the
 * same thing on every platform.
 * @param {string} pth - Absolute path of a file or a directory
 * @param {string} base - Directory the globs resolve against
 * @return {string} - What a pattern is matched against
 */
const slashed = function(pth, base) {
  return path.relative(base, pth).split(path.sep).join('/')
}

/**
 * Two strings ranked by code unit, the order `Array.prototype.sort` gives with
 * no comparator at all, rather than `localeCompare`, whose answer belongs to
 * the machine's locale and so cannot underlie a report committed once and
 * diffed on every runner (#638).
 * @param {string} one - A string
 * @param {string} two - Another string
 * @return {number} - Negative, zero or positive, as a comparator answers
 */
const compared = function(one, two) {
  return Number(one > two) - Number(one < two)
}

module.exports = {
  compared,
  allFilesFrom,
  brought,
  declaredEntities,
  DOCUMENT,
  feedsOf,
  SEALED,
  slashed,
  spelledAt,
  subsetsOf,
  substituted,
  twinned,
  unresolved,
  unwritten,
  xml: {
    parsedFromFile: fromFile('XML', xmlFromString),
    parsedFromString: xmlFromString,
  },
  yaml: {
    parsedFromFile: fromFile('YAML', yamlFromString),
    parsedFromString: yamlFromString,
  },
}
