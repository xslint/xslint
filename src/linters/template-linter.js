/*
 * SPDX-FileCopyrightText: Copyright (c) 2025-2026 Max Trunnikov
 * SPDX-License-Identifier: MIT
 */

/*
 * Four checks of #208's name-resolution tier, asking what the named
 * templates and keys of a stylesheet declare: `undefined-named-template`, an
 * `xsl:call-template` naming no template (XTSE0650),
 * `undefined-template-parameter`, an `xsl:with-param` of one naming no
 * parameter of the template called (XTSE0680), `missing-template-parameter`,
 * a call omitting a required one (XTSE0690), and `undefined-key`, a `key()`
 * call naming no `xsl:key` (XTDE1260). A library calls templates its
 * importer declares as readily as it reads its importer's globals, so a
 * module is judged against each tree an entry point makes, through `wholeOf`
 * in `src/roots.js`, and a library no such tree holds is left alone.
 */

const {ON} = require('../attributes')
const {
  EDGES, attributeOf, expandedOf, nameOf, resolvable, saidOf,
} = require('../expressions')
const {expressionsOf} = require('../attributes')
const {calls, gathered, isValid, offsetOf, stringOf} = require('../syntax')
const {holding} = require('../tree')
const {importsOf} = require('../import-graph')
const {heldOf, rankedOf} = require('../precedence')
const {doubtful, surely, wholeOf} = require('../roots')
const {named} = require('../tree')
const {defect, metaOf, suppressed} = require('../checks')
const {conditional} = require('../conditions')
const {documentary} = require('../literals')
const {GAP, normalized, qualified} = require('../tokens')
const {MODERN, XSLT, since, versionOf} = require('../xsl-version')
const {logger} = require('../logger')
const path = require('path')

/**
 * Name of the check on a call naming no template.
 * @type {string}
 */
const CHECK = 'undefined-named-template'

/**
 * Name of the check on a parameter passed to a template declaring none such.
 * @type {string}
 */
const PASSED = 'undefined-template-parameter'

/**
 * Name of the check on a call omitting a parameter the template requires.
 * @type {string}
 */
const OMITTED = 'missing-template-parameter'

/**
 * Name of the check on a `key()` call naming no key.
 * @type {string}
 */
const KEYED = 'undefined-key'

/**
 * Defect metadata of each check, by name.
 * @type {{[name: string]: {severity: string, message: string}}}
 */
const META = {
  [CHECK]: metaOf(CHECK),
  [PASSED]: metaOf(PASSED),
  [OMITTED]: metaOf(OMITTED),
  [KEYED]: metaOf(KEYED),
}

/**
 * Names of the checks this linter owns.
 * @type {Array.<string>}
 */
const names = [CHECK, PASSED, OMITTED, KEYED]

/**
 * The version from which a tunnel parameter of the template called no longer
 * takes an `xsl:with-param` passing no tunnel one: XSLT 2.0 asks for a
 * template parameter of the name (§10.1.1), 3.0 for a non-tunnel one
 * (§10.1.2).
 * @type {string}
 */
const APART = '3.0'

/**
 * The version from which the name a `key()` call holds may be an EQName,
 * `Q{uri}local`, and stand among gaps, its edges cut, where XSLT 2.0 asks for
 * a lexical QName as written (§16.3.1 there, §20.2.2 in 3.0).
 * @type {string}
 */
const BRACED = '3.0'

/**
 * The braced URI opening an EQName, the gaps at either of its ends kept apart
 * from the URI they stand around.
 * @type {RegExp}
 */
const URI = new RegExp(`^Q\\{${GAP}*(?<uri>[^{}]*?)${GAP}*\\}`)

/**
 * Every XSLT element of one local name a document holds, off the walk the run
 * has already taken.
 * @param {Document} xsl - Parsed stylesheet
 * @param {string} local - The local name
 * @return {Array.<Element>} - The elements, in document order
 */
const elementsOf = function(xsl, local) {
  return named(xsl).buckets.get(`${XSLT} ${local}`) ?? []
}

/**
 * The XSLT children of one local name an element holds.
 * @param {Element} element - The element holding them
 * @param {string} local - The local name
 * @return {Array.<Element>} - The children, in document order
 */
const childrenOf = function(element, local) {
  return Array.from(element.childNodes).filter(
    (node) => node.nodeType === 1 && node.namespaceURI === XSLT &&
      node.localName === local,
  )
}

/**
 * Whether what an attribute of an element says is worked out at run time: a
 * shadow naming nothing static, which may be any value at all.
 * @param {Element} element - An XSLT element
 * @param {string} name - The attribute's name, in its plain spelling
 * @return {boolean} - True when no value can be read off it
 */
const vague = function(element, name) {
  return element.hasAttribute(`_${name}`) && saidOf(element, name).length === 0
}

/**
 * Whether an `xsl:param` or an `xsl:with-param` says it is a tunnel one, in
 * a spelling XSLT switches a boolean attribute on with.
 * @param {Element} element - The parameter
 * @return {boolean} - True when its `tunnel` is on
 */
const tunnelled = function(element) {
  return ON.includes(normalized(attributeOf(element, 'tunnel')))
}

/**
 * The templates a call of each name may reach in one tree: those of the
 * highest import precedence declaring the name, and of each lower one while
 * no template of the name above it is surely compiled. A template outside the
 * top level, in an `xsl:override`, may win anywhere, so it is always one.
 * @param {string} entry - The entry point of the tree
 * @param {Map.<string, Array.<Element>>} known - Every template of the tree
 *  by name
 * @param {object} held - The corpus, as `heldOf` reads it
 * @return {Map.<string, Array.<Element>>} - The templates by name that win
 */
const winnersOf = function(entry, known, held) {
  const levels = rankedOf(entry, true, [entry], held).reverse()
  const seen = new Set(levels.flatMap(
    ({level}) => level.templates.map(({element}) => element),
  ))
  const winners = new Map()
  for (const [name, templates] of known) {
    let settled = false
    let reached = templates.filter((one) => !seen.has(one))
    for (const {level, sure} of levels) {
      const here = level.templates.filter((one) => one.name === name)
      if (!settled) {
        reached = reached.concat(here.map(({element}) => element))
        settled = sure && here.some((one) => one.sure)
      }
    }
    winners.set(name, reached)
  }
  return winners
}

/**
 * The expanded name a key name spells at an element, with the gaps at either
 * end of a braced URI cut, as Saxon-HE 12.9 cuts them: `Q{ urn:mine}by-id` is
 * `Q{urn:mine}by-id`, and a gap inside the URI stays where it is.
 * @param {Element} element - The element holding the name
 * @param {string} lexical - The name, its own edges already cut
 * @return {string} - The expanded name
 */
const spelledOf = function(element, lexical) {
  return expandedOf(element, lexical.replace(URI, 'Q{$<uri>}'))
}

/**
 * The keys the modules of a tree declare, as the expanded names `spelledOf`
 * reads. A key whose name is worked out at run time may be any, which `null`
 * says.
 * @param {Array.<Document>} modules - The modules of the tree
 * @return {?Set.<string>} - The names declared, or null where any may be
 */
const keysOf = function(modules) {
  const keys = modules.flatMap((one) => elementsOf(one, 'key'))
  let declared = new Set(keys.map(
    (one) => spelledOf(one, attributeOf(one, 'name').replace(EDGES, '')),
  ))
  if (keys.some((one) => vague(one, 'name'))) {
    declared = null
  }
  return declared
}

/**
 * Every whole tree surely compiling each module, as its templates by the
 * expanded name they declare, those of them a call resolves to, and its keys.
 * A tree holding a template whose name is worked out at run time may declare
 * any name, which a `null` in place of both maps says.
 * @param {Array.<{file: string, xsl: Document}>} corpus - Parsed stylesheets
 * @param {Array.<{file: string, node: Element, to: string}>} imports - What
 *  `importsOf` reads
 * @return {Map.<string, Array.<{all: ?Map, won: ?Map, keys: ?Set}>>} - Each
 *  module's trees
 */
const treesOf = function(corpus, imports) {
  const documents = new Map(
    corpus.map(({file, xsl}) => [path.normalize(file), xsl]),
  )
  const held = heldOf(corpus, imports)
  const pulls = new Map()
  for (const edge of imports) {
    pulls.set(edge.file, (pulls.get(edge.file) ?? []).concat([edge]))
  }
  const trees = new Map()
  for (const tree of wholeOf(corpus, imports)) {
    const templates = tree.flatMap(
      (one) => elementsOf(documents.get(one), 'template'),
    )
    let both = {
      all: null,
      won: null,
      keys: keysOf(tree.map((one) => documents.get(one))),
    }
    if (!templates.some((one) => vague(one, 'name'))) {
      const known = new Map()
      for (const template of templates) {
        const name = nameOf(template, 'name')
        if (name !== '') {
          known.set(name, (known.get(name) ?? []).concat([template]))
        }
      }
      both = {...both, all: known, won: winnersOf(tree[0], known, held)}
    }
    for (const one of surely(tree[0], pulls, documents)) {
      trees.set(one, (trees.get(one) ?? []).concat([both]))
    }
  }
  return trees
}

/**
 * Whether a name an element carries is one to look for: it is compiled,
 * outside top-level data and every `use-when` a processor may honour, and its
 * name is read off it statically, with no prefix bound nowhere, which is
 * XTSE0280.
 * @param {Element} element - An `xsl:call-template` or `xsl:with-param`
 * @param {string} name - Its expanded name
 * @return {boolean} - True when a check may judge it
 */
const sought = function(element, name) {
  return name !== '' && resolvable(element, attributeOf(element, 'name')) &&
    !documentary(element) && !doubtful(element)
}

/**
 * Whether a call names a template some tree surely compiling it lacks.
 * @param {Element} call - An `xsl:call-template`
 * @param {Array.<{all: Map, won: Map}>} known - The templates of
 *  each tree compiling it
 * @return {boolean} - True when some tree declares no template of its name
 */
const unmatched = function(call, known) {
  const name = nameOf(call, 'name')
  return sought(call, name) && known.some((tree) => !tree.all.has(name))
}

/**
 * Whether a template declares a parameter an `xsl:with-param` passing no
 * tunnel one binds: one of its expanded name, a tunnel one counting only
 * where the call is processed before 3.0, or one whose name is worked out at
 * run time, which may be any.
 * @param {Element} template - The template called
 * @param {string} name - The expanded name passed
 * @param {boolean} apart - Whether a tunnel parameter takes none
 * @return {boolean} - True when the template declares it
 */
const declaring = function(template, name, apart) {
  return childrenOf(template, 'param').some(
    (param) => vague(param, 'name') ||
      (nameOf(param, 'name') === name && !(apart && tunnelled(param))),
  )
}

/**
 * Whether an `xsl:with-param` of a call passes a parameter no template of the
 * call's name declares in some tree surely compiling it. A tree holding no
 * such template is `undefined-named-template`'s, a tunnel parameter may reach
 * a template declaring none, and XSLT 1.0 ignores a parameter nothing
 * declares (§11.6), so a call processed below 2.0 is passed over.
 * @param {Element} passed - An `xsl:with-param` of an `xsl:call-template`
 * @param {Array.<{all: Map, won: Map}>} known - The templates of
 *  each tree compiling it
 * @return {boolean} - True when some tree's templates of that name lack it
 */
const unpassed = function(passed, known) {
  const call = passed.parentNode
  const called = nameOf(call, 'name')
  const name = nameOf(passed, 'name')
  const version = versionOf(call)
  return since(version, MODERN) && sought(passed, name) &&
    resolvable(call, attributeOf(call, 'name')) &&
    !vague(passed, 'tunnel') && !tunnelled(passed) &&
    known.some((tree) => tree.won.has(called) && tree.won.get(called).every(
      (template) => !declaring(template, name, since(version, APART)),
    ))
}

/**
 * The expanded name the string a `key()` call holds spells at the version in
 * force: a lexical QName whose prefix is bound, and from 3.0 an EQName too,
 * read by `spelledOf` with its edges cut. A string spelling neither names no
 * key, which empty says.
 * @param {{node: Node, version: string}} found - The record holding the call
 * @param {string} written - The string the call holds
 * @return {string} - The expanded name, or empty where it spells none
 */
const keyedOf = function(found, written) {
  const element = holding(found.node)
  let lexical = written
  let spelt = qualified(written)
  if (since(found.version, BRACED)) {
    lexical = written.replace(EDGES, '')
    spelt = qualified(lexical) || lexical.startsWith('Q{')
  }
  let name = ''
  if (spelt && resolvable(element, lexical)) {
    name = spelledOf(element, lexical)
  }
  return name
}

/**
 * The `key()` calls of a document naming a key by a string literal from XSLT
 * 2.0, each with the record it stands in and the name `keyedOf` reads. XSLT
 * 1.0 defines no error for a key nothing declares, and a pattern naming one
 * matches nothing, so neither is one, nor a name worked out at run time.
 * @param {Document} xsl - Parsed stylesheet
 * @return {Array.<{found: object, node: object, name: string}>} - The calls
 */
const keyCallsOf = function(xsl) {
  return expressionsOf(xsl).filter(
    (found) => !found.pattern && since(found.version, MODERN) &&
      isValid(found) && !documentary(holding(found.node)) &&
      !doubtful(holding(found.node)),
  ).flatMap(
    (found) => gathered(found, ['call'])
      .filter((node) => calls(found, node, 'key') && node.children.length > 0)
      .map((node) => ({
        found: found,
        node: node,
        written: stringOf(found, node.children[0]),
      }))
      .filter(({written}) => written !== null)
      .map(({written, ...call}) => ({...call, name: keyedOf(found, written)})),
  )
}

/**
 * Whether a template declares a parameter that a call must pass: a
 * non-tunnel `xsl:param` saying `required` which no `xsl:with-param` of the
 * call names. A parameter whose name, `required` or `tunnel` is worked out at
 * run time, or which a `use-when` may drop, is none to ask for.
 * @param {Element} template - The template called
 * @param {Set.<string>} passed - The expanded names the call passes
 * @return {boolean} - True when the template requires one the call omits
 */
const requiring = function(template, passed) {
  return childrenOf(template, 'param').some(
    (param) => !vague(param, 'name') && !vague(param, 'tunnel') &&
      !tunnelled(param) && !conditional(param) &&
      ON.includes(normalized(attributeOf(param, 'required'))) &&
      !passed.has(nameOf(param, 'name')),
  )
}

/**
 * Whether a call omits a required parameter of every template it may reach in
 * some tree surely compiling it, any `xsl:with-param` of the name passing it,
 * tunnel or not, as Saxon reads it. A call below 2.0 is passed over, as is one
 * passing a parameter whose name may be any or is none to read, and a tree
 * holding no template of the name is `undefined-named-template`'s.
 * @param {Element} call - An `xsl:call-template`
 * @param {Array.<{all: Map, won: Map}>} known - The templates of
 *  each tree compiling it
 * @return {boolean} - True when some tree's templates all require one
 */
const omitted = function(call, known) {
  const called = nameOf(call, 'name')
  const passed = new Set(
    childrenOf(call, 'with-param').map((one) => nameOf(one, 'name')),
  )
  return since(versionOf(call), MODERN) && sought(call, called) &&
    !passed.has('') &&
    known.some((tree) => (tree.won.get(called) ?? []).length > 0 &&
      tree.won.get(called).every((template) => requiring(template, passed)))
}

/**
 * What each check judges: the elements of a document it reads, and whether
 * one is at fault against the trees compiling its module.
 * @type {{[name: string]: {held: function(Document): Array.<Element>,
 *  faulty: function(Element, Array.<object>): boolean}}}
 */
const JUDGED = {
  [CHECK]: {held: (xsl) => elementsOf(xsl, 'call-template'), faulty: unmatched},
  [PASSED]: {
    held: (xsl) => elementsOf(xsl, 'call-template')
      .flatMap((call) => childrenOf(call, 'with-param')),
    faulty: unpassed,
  },
  [OMITTED]: {
    held: (xsl) => elementsOf(xsl, 'call-template'),
    faulty: omitted,
  },
}

/**
 * Lint the corpus for an `xsl:call-template` naming a template its
 * stylesheet does not declare, for an `xsl:with-param` of one naming no
 * parameter of the template it calls, for a call omitting a parameter the
 * template requires, and for a `key()` call naming no key.
 * @param {Array.<{file: string, content: string, xsl: Document}>} corpus -
 *  Parsed stylesheets
 * @param {Array.<string>} suppressions - Array of suppressed checks
 * @return {{name: string, severity: string, message: string, file: string,
 *  line: number, pos: number}[]} - Defects found
 */
const lintByTemplate = function(corpus, suppressions = []) {
  logger.debug(`Template linting started`)
  const asked = names.filter((name) => !suppressed(name, suppressions))
  let defects = []
  if (asked.length > 0) {
    const trees = treesOf(corpus, importsOf(corpus))
    defects = asked.filter((name) => name !== KEYED).flatMap(
      (name) => corpus.flatMap(({file, xsl}) => {
        const known = (trees.get(path.normalize(file)) ?? [])
          .filter((tree) => tree.all !== null)
        return JUDGED[name].held(xsl)
          .filter((element) => JUDGED[name].faulty(element, known))
          .map((element) => ({
            name: name,
            severity: META[name].severity,
            message: META[name].message,
            file: file,
            line: element.lineNumber,
            pos: element.columnNumber,
          }))
      }),
    )
    if (asked.includes(KEYED)) {
      defects = defects.concat(corpus.flatMap((source) => {
        const known = trees.get(path.normalize(source.file)) ?? []
        return keyCallsOf(source.xsl)
          .filter(({name}) => known.some((tree) => name === '' ||
            (tree.keys !== null && !tree.keys.has(name))))
          .map(({found, node}) => defect(
            KEYED, META[KEYED], source, found, offsetOf(found, node),
          ))
      }))
    }
  }
  logger.debug(`Found ${defects.length} template defects`)
  return defects
}

module.exports = {
  lintByTemplate,
  names,
}
