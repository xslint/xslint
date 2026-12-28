/*
 * SPDX-FileCopyrightText: Copyright (c) 2025-2026 Max Trunnikov
 * SPDX-License-Identifier: MIT
 */

/*
 * Loads `checks/corpus/*.yaml`, the cross-file rules. A cross-file check asks
 * one question of every declaration against every usage, so the work is their
 * product, and it stays affordable because a usage selector is evaluated once
 * per corpus (#755) and a declaration is a `Map.get` into the names `indexed`
 * holds rather than a scan of every usage (#783). A reference is read off the
 * tokens rather than the text, so a name inside a literal or a comment
 * references nothing, a gap before the bracket hides nothing, and a `$` is
 * asked before the bracket (#498, #776). A value holding a brace is read whole
 * and as an attribute value template, the names of both readings unioned, and
 * every selector is served off the shared walk through `chosen` (#811).
 */

const {chosen} = require('../selectors')
const {
  EDGES, attributeOf, enclosed, expandedOf, nameOf, saidOf, staticOf,
} = require('../expressions')
const {answering, called, expanded} = require('../calls')
const {expressionsOf, overruled} = require('../attributes')
const {graphOf, linked, reaching} = require('../import-graph')
const {xslt} = require('../precedence')
const {parseOf} = require('../syntax')
const {holding} = require('../tree')
const {GAPS, TOKENS, TRIVIA, tokenized} = require('../tokens')
const {kinds} = require('../resources/checks.json')
const {logger} = require('../logger')
const {Minimatch} = require('minimatch')
const path = require('path')

/**
 * Corpus checks: the name suppressions match against, plus the
 * declaration/usage selectors and defect metadata.
 * @type {Array.<{name: string, declaration: string, usage: string,
 *  severity: string, message: string}>}
 */
const CHECKS = Object.entries(kinds.corpus).map(([name, check]) => ({
  name, ...check,
}))

/**
 * Nodes each xpath selects, per corpus, so several checks naming one selector
 * pay for it once. Weakly held, so a corpus is collected with its answers.
 * @type {WeakMap.<Array, Map.<string, Array.<Node>>>}
 */
const SELECTED = new WeakMap()

/**
 * Usages against the names they reference, by kind and per usage set, so the
 * corpus is lexed once rather than once for a declaration or for a kind.
 * @type {WeakMap.<Array, Map.<string, Map.<string, Array.<Node>>>>}
 */
const INDEXED = new WeakMap()

/**
 * The records `expressionsOf` yields for a document, by the node carrying
 * them, so a usage asks for its own expressions rather than lexing a value it
 * cannot tell an expression from (#1008).
 * @type {WeakMap.<Document, Map.<Node, Array.<object>>>}
 */
const RECORDED = new WeakMap()

/**
 * The text value templates of a corpus: every text node a record stands in,
 * which is the one kind of expression an attribute selector cannot reach.
 * @type {WeakMap.<Array, Array.<Node>>}
 */
const TEMPLATED = new WeakMap()

/**
 * Names of the checks this linter owns.
 * @type {Array.<string>}
 */
const names = CHECKS.map((check) => check.name)

/**
 * Whether the attribute sits inside the declaration's own subtree, so a
 * function that only calls itself does not count as used.
 * @param {Node} declaration - Declaring node
 * @param {Node} attribute - Usage node, an attribute or a text node
 * @return {boolean} - True when the attribute is within the declaration
 */
const within = function(declaration, attribute) {
  let node = holding(attribute)
  while (node && node !== declaration) {
    node = node.parentNode
  }
  return node === declaration
}

/**
 * Usages against the name each one calls by exact identity, per usage set, for
 * a check reading names rather than a kind of reference: the attribute value
 * of an `xsl:call-template`, read statically where it is a shadow (#1009), and
 * never a plain one a shadow beside it overrules (#1496).
 * @type {WeakMap.<Array, Map.<string, Array.<Node>>>}
 */
const IDENTIFIED = new WeakMap()

/**
 * The usages naming each name by exact identity, built once for a usage set.
 * @param {Array.<Node>} usages - Usage attributes across the corpus
 * @return {Map.<string, Array.<Node>>} - Usages against the names they hold
 */
const identified = function(usages) {
  if (!IDENTIFIED.has(usages)) {
    const index = new Map()
    for (const usage of usages.filter((one) => !overruled(one))) {
      const name = expandedOf(usage.ownerElement, staticOf(usage.value).trim())
      if (!index.has(name)) {
        index.set(name, [])
      }
      index.get(name).push(usage)
    }
    IDENTIFIED.set(usages, index)
  }
  return IDENTIFIED.get(usages)
}

/**
 * Whether a downstream project calls the declaration, which the corpus cannot
 * show: it is global, and a `public:` glob matches its name as the declaring
 * stylesheet spells it, prefix and all, since the configuration binds no
 * prefix to a namespace (#1158). The name is the one its index keys, read in
 * either spelling (#1478, #1496).
 * @param {Node} declaration - Declaring node
 * @param {Array.<Minimatch>} globs - The `public` globs, compiled
 * @return {boolean} - True when the declaration is a public one
 */
const exposed = function(declaration, globs) {
  return declaration.parentNode === declaration.ownerDocument.documentElement &&
    globs.some((glob) => glob.match(attributeOf(declaration, 'name').trim()))
}

/**
 * The visibilities XSLT 3.0 gives a component that a using package may call or
 * override, so the package declaring it cannot show every caller (#1158).
 * @type {Array.<string>}
 */
const OUTWARD = ['public', 'final', 'abstract']

/**
 * The key a token of an `xsl:expose` stands under: a wildcard over every name
 * or over every namespace as written, and any other token expanded at the
 * element, so `p:*` keys the namespace `p` is bound to and `p:x#2` the
 * expanded name and arity.
 * @param {Element} expose - The `xsl:expose`
 * @param {string} token - A token of its `names`
 * @return {string} - The key
 */
const keyOf = function(expose, token) {
  let key = expandedOf(expose, token)
  if (token === '*' || token.startsWith('*:')) {
    key = token
  }
  return key
}

/**
 * The rules the `xsl:expose` children of a package manifest give, each token
 * keyed by the component kind it names and by `keyOf`, beside the visibility
 * and the place of its element in document order. A later element takes over
 * a key an earlier one gave, the spec settling each tie on the last.
 * @param {Element} manifest - An `xsl:package`
 * @return {Map.<string, {visibility: string, order: number}>} - The rules
 */
const ruled = function(manifest) {
  const rules = new Map()
  Array.from(manifest.childNodes)
    .filter((node) => xslt(node, ['expose']))
    .forEach((expose, order) => attributeOf(expose, 'names').split(GAPS)
      .filter((token) => token !== '')
      .forEach((token) => rules.set(
        `${attributeOf(expose, 'component').trim()} ${keyOf(expose, token)}`,
        {visibility: attributeOf(expose, 'visibility').trim(), order},
      )))
  return rules
}

/**
 * The visibility the last rule matching the declaration under one of the keys
 * gives, its kind named or `*`, or nothing where no rule matches.
 * @param {Map.<string, {visibility: string, order: number}>} rules - The rules
 * @param {string} kind - The kind of component the declaration is
 * @param {Array.<string>} keys - The keys it answers under
 * @return {Array.<string>} - The visibility, or nothing
 */
const latest = function(rules, kind, keys) {
  return keys
    .flatMap((key) => [rules.get(`${kind} ${key}`), rules.get(`* ${key}`)])
    .filter((rule) => rule !== undefined)
    .sort((one, two) => two.order - one.order)
    .slice(0, 1)
    .map((rule) => rule.visibility)
}

/**
 * The visibility of a global declaration under a package's rules, the first
 * of: the last `xsl:expose` naming it outright, or by its arity for a
 * function; its own `visibility`; the last naming its namespace or its local
 * name by a wildcard; the last naming every name; and `private` (XSLT 3.0
 * §3.5.3.1). Each step costs a lookup, whatever the package exposes.
 * @param {Element} declaration - Declaring node
 * @param {Map.<string, {visibility: string, order: number}>} rules - The rules
 * @return {string} - The visibility
 */
const visibilityOf = function(declaration, rules) {
  const kind = declaration.localName
  const name = nameOf(declaration, 'name')
  const brace = name.indexOf('}') + 1
  let named = [name]
  if (kind === 'function') {
    named = named.concat(answering(declaration)
      .map((key) => `${name}${key.slice(key.lastIndexOf('#'))}`))
  }
  return [
    latest(rules, kind, named),
    saidOf(declaration, 'visibility').map((said) => said.trim()),
    latest(rules, kind, [`${name.slice(0, brace)}*`, `*:${name.slice(brace)}`]),
    latest(rules, kind, ['*']),
    ['private'],
  ].find((tier) => tier.length > 0)[0]
}

/**
 * The rules of every package governing each module of the corpus: a package
 * governs its own document and each module its `xsl:import` and `xsl:include`
 * reach. A corpus holding no package walks no import at all.
 * @param {Array.<{file: string, xsl: Document}>} corpus - Parsed stylesheets
 * @return {Map.<Document, Array.<Map>>} - The rules governing each module
 */
const packagesOf = function(corpus) {
  const governed = new Map()
  const manifests = corpus
    .filter(({xsl}) => xslt(xsl.documentElement, ['package']))
  if (manifests.length > 0) {
    const links = linked(graphOf(corpus), 'from', 'to')
    const modules = new Map(
      corpus.map(({file, xsl}) => [path.normalize(file), xsl]),
    )
    for (const {file, xsl} of manifests) {
      const rules = ruled(xsl.documentElement)
      for (const one of reaching(new Set([path.normalize(file)]), links)) {
        const stylesheet = modules.get(one)
        governed.set(
          stylesheet, (governed.get(stylesheet) ?? []).concat([rules]),
        )
      }
    }
  }
  return governed
}

/**
 * Whether a package lets a using one call the declaration: it is global, and
 * some package governing its module makes it public, final or abstract. A
 * module no package of the corpus reaches answers to its own `visibility`, the
 * package pulling it in standing outside the run (#1158).
 * @param {Element} declaration - Declaring node
 * @param {Map.<Document, Array.<Map>>} packages - What `packagesOf` answers
 * @return {boolean} - True when a using package may call it
 */
const published = function(declaration, packages) {
  return declaration.parentNode === declaration.ownerDocument.documentElement &&
    (packages.get(declaration.ownerDocument) ?? [new Map()])
      .some((rules) => OUTWARD.includes(visibilityOf(declaration, rules)))
}

/**
 * Whether the declaration replaces a used package's own from an
 * `xsl:override`, so the code of that package calls it, and that package
 * rarely stands in the corpus being linted (#1448).
 * @param {Element} declaration - Declaring node
 * @return {boolean} - True when an `xsl:override` declares it
 */
const overriding = function(declaration) {
  return xslt(declaration.parentNode, ['override'])
}

/**
 * The declarations of a check across the corpus.
 * @param {Array.<{file: string, xsl: Document}>} corpus - Parsed stylesheets
 * @param {object} check - The check to apply
 * @return {Array.<{file: string, node: Node}>} - Declaring nodes, by file
 */
const declared = function(corpus, check) {
  return corpus.flatMap(({file, xsl}) =>
    chosen(xsl, check.declaration).map((node) => ({file, node})))
}

/**
 * Defects of a check matching a declaration's name against the usage values by
 * exact identity, followed through the call graph: a template only a loop of
 * its own calls never runs (#1009), while one nothing calls may be what a run
 * enters, so it is reported alone and what it calls is not. A shadow usage no
 * static reading places silences the check (#851).
 * @param {Array.<{file: string, xsl: Document}>} corpus - Parsed stylesheets
 * @param {object} check - The check to apply
 * @param {function(Node): boolean} open - Whether a caller outside the corpus
 *  may reach the declaration
 * @return {Array.<object>} - Defects found
 */
const byName = function(corpus, check, open) {
  const usages = across(corpus, check.usage)
  let defects = []
  if (!identified(usages).has('')) {
    const declarations = declared(corpus, check)
    const used = reachable(check, declarations, usages, new Set(declarations
      .filter(({node}) => open(node) ||
        mentioning(usages, check, node).length === 0)
      .map(({node}) => node)))
    defects = declarations
      .filter(({node}) => !used.has(node) && !open(node))
      .map(({file, node}) => defect(check, file, node))
  }
  return defects
}

/**
 * Whether the usage is in scope for the declaration. A `scoped` declaration —
 * a variable — is visible only within its parent's subtree, except a top-level
 * one, which an importing stylesheet in another file can also see. An unscoped
 * declaration — a function — is global, so every usage is in scope.
 * @param {object} check - The check to apply
 * @param {Node} declaration - Declaring node
 * @param {Node} usage - Usage node
 * @return {boolean} - True when the usage can see the declaration
 */
const inScope = function(check, declaration, usage) {
  return !check.scoped ||
    within(declaration.parentNode, usage) ||
    (declaration.parentNode === declaration.ownerDocument.documentElement &&
      usage.ownerDocument !== declaration.ownerDocument)
}

/**
 * The kinds of reference a check may name in its `reference`, which is what
 * `referencing` reads off the tokens: a `call` is a name a bracket or a `#`
 * stands behind, a `variable` one a `$` stands in front of.
 * @type {Array.<string>}
 */
const REFERENCES = ['call', 'variable']

/**
 * The kinds a name is lexed as, called or carried by a `$` alike — a prefixed
 * name tight against its bracket is one token of its own, and every other
 * spelling is a plain name.
 * @type {Array.<string>}
 */
const NAMES = [TOKENS.NAME, TOKENS.USER_FUNCTION]

/**
 * What may stand behind a called name: the bracket a call opens with, or the
 * `#` of the named function reference XSLT 3.0 writes instead.
 * @type {Array.<string>}
 */
const OPENS = [TOKENS.LPAREN, TOKENS.HASH]

/**
 * The characters a reference of any kind is spelled with, so a value holding
 * none of them is never lexed — most of an attribute set holds no expression.
 * @type {Array.<string>}
 */
const MARKS = ['$', '(', '#']

/**
 * The kind of reference a check names, refused here rather than obeyed where
 * this linter reads no such kind: an index built for a word no scan answers
 * holds no name at all, so every declaration in the corpus is reported dead.
 * `test/conformance.test.js` holds every check's `reference` to that list, so
 * this stands in front of a check nobody has written yet (#498).
 * @param {string} reference - What the check's `reference` names
 * @return {string} - The kind, where this linter reads one
 */
const kinded = function(reference) {
  if (!REFERENCES.includes(reference)) {
    throw new Error(
      [
        `The reference kind "${reference}" is none of`,
        `${REFERENCES.join(', ')}, so nothing would be read as a reference`,
        'and every declaration would be reported as dead',
      ].join(' '),
    )
  }
  return reference
}

/**
 * The records a document's expressions carry for one node, built once for the
 * document: none for an attribute holding no expression at all, such as the
 * output text of a literal result element (#1008).
 * @param {Node} node - Usage node
 * @return {Array.<object>} - Its records, as `expressionsOf` yields them
 */
const recordsOf = function(node) {
  const xsl = node.ownerDocument
  if (!RECORDED.has(xsl)) {
    const held = new Map()
    for (const found of expressionsOf(xsl)) {
      held.set(found.node, (held.get(found.node) ?? []).concat([found]))
    }
    RECORDED.set(xsl, held)
  }
  return RECORDED.get(xsl).get(node) ?? []
}

/**
 * The expressions a usage holds. A text node holds what its records say, the
 * braces of a text value template. An attribute holds its value and every
 * expression its braces enclose, since `//@*` cannot tell an expression from
 * an attribute value template and both readings are taken (#498).
 * @param {Node} usage - Usage node
 * @return {Array.<string>} - The expressions to read names off
 */
const readings = function(usage) {
  let found = recordsOf(usage).map((one) => one.expression)
  if (usage.nodeType === 2) {
    found = [usage.value]
    if (usage.value.includes('{')) {
      found = found.concat(enclosed(usage.value).map((brace) => brace.value))
    }
  }
  return found
}

/**
 * What stands for an arity nobody could read, where the expression holding a
 * call did not parse: such a call answers every declaration of its name.
 * @type {string}
 */
const UNREAD = 'unread'

/**
 * Whether a record may call a stylesheet function at all. XSLT refuses an
 * unprefixed name on an `xsl:function` (XTSE0740), so a call reaching one is
 * prefixed or braced, and an expression holding no colon is never walked.
 * @param {object} found - The record
 * @return {boolean} - True when a prefixed or braced name may stand in it
 */
const prefixed = function(found) {
  return found.expression.includes(':')
}

/**
 * Every name a usage references, by the kind of reference it is: a name a `$`
 * stands in front of is a variable, one a bracket or a `#` stands behind is a
 * call, and the `$` is asked first. Read off the tokens and never off the
 * text, so a name inside a string literal or a comment is none (#498). A call
 * is keyed by name and arity, off the parse wherever a record parsed (#1008).
 * @param {Node} usage - Usage node
 * @return {Map.<string, Set.<string>>} - The names it references, by kind
 */
const referencing = function(usage) {
  const names = new Map(REFERENCES.map((kind) => [kind, new Set()]))
  const records = recordsOf(usage)
  const read = readings(usage)
  let unparsed = read
  if (records.length > 0) {
    unparsed = []
    for (const found of records.filter(prefixed)) {
      const parse = parseOf(found)
      if (parse.fault === '') {
        called(found, parse).forEach(
          ({key}) => names.get('call').add(key),
        )
      } else {
        unparsed.push(found.expression)
      }
    }
  }
  for (const reading of read) {
    const tokens = tokenized(reading)
      .filter(({type}) => !TRIVIA.includes(type))
    tokens.forEach((token, at) => {
      if (NAMES.includes(token.type) && at > 0 &&
        tokens[at - 1].type === TOKENS.DOLLAR) {
        names.get('variable').add(token.value)
      } else if (NAMES.includes(token.type) && at + 1 < tokens.length &&
        OPENS.includes(tokens[at + 1].type) && unparsed.includes(reading)) {
        let name = expanded(usage, token.value)
        if (at > 0 && tokens[at - 1].type === TOKENS.URI) {
          name = `{${tokens[at - 1].value.slice(2, -1)}}${token.value}`
        }
        names.get('call').add(`${name}#${UNREAD}`)
      }
    })
  }
  return names
}

/**
 * The XSLT elements no attribute of which calls a stylesheet function: `names`
 * selects components, of the package itself on `xsl:expose` (#1158) and of
 * the used one on `xsl:accept` (§3.5.3.2, #1453), and the rest are static
 * expressions, which may still read a static variable.
 * @type {Array.<string>}
 */
const SELECTING = ['expose', 'accept']

/**
 * Every kind's index out of one lexing of the usage set, the memo below being
 * per usage set: a pass for each kind would lex DocBook-XSL's 72,077
 * attributes twice over, a value holding none of the characters a reference
 * is spelled with is never lexed (#498), and a plain one a shadow overrules
 * references nothing, a processor never reading it (#1526).
 * @param {Array.<Node>} usages - Usage nodes across the corpus
 * @return {Map.<string, Map.<string, Array.<Node>>>} - Usages by kind and name
 */
const collected = function(usages) {
  const index = new Map(REFERENCES.map((kind) => [kind, new Map()]))
  for (const usage of usages) {
    if (MARKS.some((mark) => usage.nodeValue.includes(mark)) &&
      !(usage.nodeType === 2 && overruled(usage))) {
      for (const [kind, mentioned] of referencing(usage)) {
        if (kind !== 'call' || !xslt(holding(usage), SELECTING)) {
          const held = index.get(kind)
          for (const name of mentioned) {
            if (!held.has(name)) {
              held.set(name, [])
            }
            held.get(name).push(usage)
          }
        }
      }
    }
  }
  return index
}

/**
 * The usages referencing each name, by kind, built once for a usage set. A
 * declaration then costs a lookup rather than a scan of every usage: the scan
 * asked its question once per distinct name, which over DocBook-XSL is
 * `unused-variable` alone taking 1207 names against 72,077 attributes — 87
 * million substring tests, and 98% of what this stage spent scanning (#783).
 * @param {Array.<Node>} usages - Usage nodes across the corpus
 * @param {string} kind - Which kind of reference to look a name up under
 * @return {Map.<string, Array.<Node>>} - Usages against the names they hold
 */
const indexed = function(usages, kind) {
  if (!INDEXED.has(usages)) {
    INDEXED.set(usages, collected(usages))
  }
  return INDEXED.get(usages).get(kind)
}

/**
 * Nodes an xpath selects across the whole corpus, chosen once for each corpus
 * and xpath rather than once for each check that names it. Three of the four
 * cross-file checks give `//@*` as their usage, and choosing every attribute of
 * DocBook-XSL's 291 stylesheets costs 1.7 seconds, so asking per check spent
 * five of them answering one question three times over (#755).
 * @param {Array.<{file: string, xsl: Document}>} corpus - Parsed stylesheets
 * @param {string} xpath - The selector to apply
 * @return {Array.<Node>} - The nodes it selects
 */
const across = function(corpus, xpath) {
  if (!SELECTED.has(corpus)) {
    SELECTED.set(corpus, new Map())
  }
  const remembered = SELECTED.get(corpus)
  if (!remembered.has(xpath)) {
    remembered.set(xpath, corpus.flatMap(({xsl}) => chosen(xsl, xpath)))
  }
  return remembered.get(xpath)
}

/**
 * The usages a reference check reads: the attributes its selector chooses, and
 * every text value template of the corpus — a 3.0 text node under an on
 * `expand-text` holds expressions as surely as a `select` does, and `//@*`
 * reaches none of them (#1008). Built once for a corpus and selector.
 * @param {Array.<{file: string, xsl: Document}>} corpus - Parsed stylesheets
 * @param {object} check - The check to apply, carrying a `usage` selector
 * @return {Array.<Node>} - The usage nodes
 */
const usagesOf = function(corpus, check) {
  if (!TEMPLATED.has(corpus)) {
    TEMPLATED.set(corpus, new Map())
  }
  const remembered = TEMPLATED.get(corpus)
  if (!remembered.has(check.usage)) {
    remembered.set(check.usage, across(corpus, check.usage).concat(
      corpus.flatMap(({xsl}) => [...new Set(expressionsOf(xsl)
        .map((found) => found.node)
        .filter((node) => node.nodeType !== 2))]),
    ))
  }
  return remembered.get(check.usage)
}

/**
 * The names a declaration answers to in the index, the gaps at its name's
 * edges stripped as a processor strips them (#1450, #1487). A variable
 * answers to its name. A function answers to its expanded name at every arity
 * its parameters allow, one XSLT 4.0 marks optional lowering the floor, and
 * to a call whose arity went unread (#1008).
 * @param {object} check - The check to apply, carrying a `reference` kind
 * @param {Node} declaration - Declaring node
 * @return {Array.<string>} - The keys to look it up under
 */
const keysOf = function(check, declaration) {
  let keys
  if (kinded(check.reference) === 'call') {
    const name = expanded(
      declaration, attributeOf(declaration, 'name').replace(EDGES, ''),
    )
    keys = [`${name}#${UNREAD}`].concat(answering(declaration))
  } else {
    keys = [attributeOf(declaration, 'name').replace(EDGES, '')]
  }
  return keys
}

/**
 * The usages referencing a declaration, looked up rather than scanned for.
 * Asking it is still how a caller asks the cheap question first: `within`
 * climbs to the document root for every pair it rejects, and almost every pair
 * is rejected, so a structural test placed ahead of this one spent a full
 * ancestor walk to learn what the index already says (#755).
 * @param {Array.<Node>} usages - Usage nodes across the corpus
 * @param {object} check - The check to apply, with or without a `reference`
 * @param {Node} declaration - Declaring node
 * @return {Array.<Node>} - The usages referencing it
 */
const mentioning = function(usages, check, declaration) {
  let found
  if (check.reference === undefined) {
    found = identified(usages).get(
      expandedOf(declaration, attributeOf(declaration, 'name').trim()),
    ) ?? []
  } else {
    const index = indexed(usages, kinded(check.reference))
    found = [...new Set(keysOf(check, declaration)
      .flatMap((key) => index.get(key) ?? []))]
  }
  return found
}

/**
 * The innermost declaration whose subtree holds the usage, or null when the
 * usage sits outside every declaration — a call from a template is such a
 * root, a call from another function's body is not.
 * @param {Set.<Node>} declarations - The declaring nodes
 * @param {Node} usage - Usage node
 * @return {?Node} - Enclosing declaration, or null
 */
const enclosing = function(declarations, usage) {
  let node = holding(usage)
  while (node && !declarations.has(node)) {
    node = node.parentNode
  }
  return node
}

/**
 * The declarations reached from a root — a reference outside every
 * declaration's body, or inside one of the `entered` — by following the call
 * graph: a declaration is used when an in-scope reference to it sits in a root
 * or in another declaration itself used, so a cycle nothing enters reaches
 * nothing.
 * @param {object} check - The check to apply, with or without a `reference`
 * @param {Array.<{file: string, node: Node}>} declarations - Declaring nodes
 * @param {Array.<Node>} usages - Usage nodes across the corpus
 * @param {Set.<Node>} entered - Declarations whose calls count as roots
 * @return {Set.<Node>} - The used declarations
 */
const reachable = function(check, declarations, usages, entered) {
  const subtrees = new Set(declarations.map(({node}) => node))
  const references = declarations.map(({node}) => ({
    node,
    hosts: mentioning(usages, check, node)
      .filter((usage) =>
        !within(node, usage) && inScope(check, node, usage))
      .map((usage) => enclosing(subtrees, usage)),
  }))
  const used = new Set()
  let growing = true
  while (growing) {
    growing = false
    references
      .filter((reference) => !used.has(reference.node))
      .filter((reference) =>
        reference.hosts.some((host) =>
          host === null || entered.has(host) || used.has(host)))
      .forEach((reference) => {
        used.add(reference.node)
        growing = true
      })
  }
  return used
}

/**
 * Defects of a check that flags a declaration whose reference string appears
 * in no usage value anywhere in the corpus — a stylesheet function nothing
 * calls (`name(`), counting its own body too, so a function that only calls
 * itself is referenced and left to the reachability check instead.
 * @param {Array.<{file: string, xsl: Document}>} corpus - Parsed stylesheets
 * @param {object} check - The check to apply, carrying a `reference` template
 * @param {function(Node): boolean} open - Whether a caller outside the corpus
 *  may reach the declaration
 * @return {Array.<object>} - Defects found
 */
const byCall = function(corpus, check, open) {
  const usages = usagesOf(corpus, check)
  return declared(corpus, check)
    .filter(({node}) => !open(node))
    .filter(({node}) => mentioning(usages, check, node).length === 0)
    .map(({file, node}) => defect(check, file, node))
}

/**
 * Defects of a scoped check that flags a declaration referenced by no in-scope
 * usage — a variable read by `$name` from nowhere its scope reaches. Its own
 * subtree is excluded, so a self-reference is not use.
 * @param {Array.<{file: string, xsl: Document}>} corpus - Parsed stylesheets
 * @param {object} check - The check to apply, carrying a `reference` template
 * @param {function(Node): boolean} open - Whether a caller outside the corpus
 *  may reach the declaration
 * @return {Array.<object>} - Defects found
 */
const byScope = function(corpus, check, open) {
  const usages = usagesOf(corpus, check)
  return declared(corpus, check)
    .filter(({node}) => !open(node))
    .filter(({node}) => !mentioning(usages, check, node).some((usage) =>
      !within(node, usage) && inScope(check, node, usage)))
    .map(({file, node}) => defect(check, file, node))
}

/**
 * Defects of a reachability check that flags a declaration referenced
 * somewhere yet reached by no call from outside a function body — a function
 * called only from functions that are themselves never reached, so it never
 * runs. A function nothing references at all is left to the by-call check,
 * not double-reported here.
 * @param {Array.<{file: string, xsl: Document}>} corpus - Parsed stylesheets
 * @param {object} check - The check to apply, carrying a `reference` template
 * @param {function(Node): boolean} open - Whether a caller outside the corpus
 *  may reach the declaration
 * @return {Array.<object>} - Defects found
 */
const byReachability = function(corpus, check, open) {
  const usages = usagesOf(corpus, check)
  const declarations = declared(corpus, check)
  const used = reachable(check, declarations, usages, new Set(declarations
    .filter(({node}) => open(node)).map(({node}) => node)))
  return declarations
    .filter(({node}) => !used.has(node) && !open(node))
    .filter(({node}) => mentioning(usages, check, node).length > 0)
    .map(({file, node}) => defect(check, file, node))
}

/**
 * Defects of one check, dispatched by how it defines use: a named template by
 * the exact identity of a called name, a function by whether it is called at
 * all, a function unreachable when called only from functions never reached,
 * and a variable by an in-scope reference.
 * @param {Array.<{file: string, xsl: Document}>} corpus - Parsed stylesheets
 * @param {object} check - The check to apply
 * @param {function(Node): boolean} open - Whether a caller outside the corpus
 *  may reach the declaration
 * @return {Array.<object>} - Defects found
 */
const defectsOf = function(corpus, check, open) {
  let strategy = byCall
  if (!check.reference) {
    strategy = byName
  } else if (check.reachable) {
    strategy = byReachability
  } else if (check.scoped) {
    strategy = byScope
  }
  return strategy(corpus, check, open)
}

/**
 * A defect for the declaring node.
 * @param {object} check - The check that fired
 * @param {string} file - File the node belongs to
 * @param {Node} node - Declaring node
 * @return {object} - Defect
 */
const defect = function(check, file, node) {
  return {
    name: check.name,
    severity: check.severity,
    message: check.message,
    file: file,
    line: node.lineNumber,
    pos: node.columnNumber,
  }
}

/**
 * Lint the whole corpus of stylesheets by cross-file checks. A declaration is
 * a defect only when it is used by no stylesheet in the corpus — matched by
 * name for a named template, by call for a function, by reachability for a
 * function called only from dead callers, or by in-scope reference for a
 * variable — and no `public:` glob, package or `xsl:override` opens it.
 * @param {Array.<{file: string, xsl: Document}>} corpus - Parsed stylesheets
 * @param {Array.<string>} suppressions - Array of suppressed checks
 * @param {Array.<string>} globs - Globs over the names of the templates,
 *  functions and global variables the configuration declares public (#1158)
 * @return {{name: string, severity: string, message: string, file: string,
 *  line: number, pos: number}[]} - Defects found
 */
const lintByCorpus = function(corpus, suppressions = [], globs = []) {
  logger.debug(`Corpus linting started`)
  const compiled = globs.map((glob) => new Minimatch(glob))
  const packages = packagesOf(corpus)
  const defects = CHECKS
    .filter((check) => !suppressions.some((sup) => check.name.includes(sup)))
    .flatMap((check) => defectsOf(
      corpus, check,
      (node) => overriding(node) || exposed(node, compiled) ||
        published(node, packages),
    ))
  logger.debug(`Found ${defects.length} corpus defects`)
  return defects
}

/**
 * The `public:` globs no global declaration of the corpus answers to: a
 * mistyped or stale one exempts nothing, and the run names it. A check the
 * run turns off still declares what a glob may name (#1158).
 * @param {Array.<{file: string, xsl: Document}>} corpus - Parsed stylesheets
 * @param {Array.<string>} globs - The `public` globs of the configuration
 * @return {Array.<string>} - The globs that match nothing
 */
const unexposed = function(corpus, globs) {
  return globs
    .map((glob) => new Minimatch(glob))
    .filter((glob) => !CHECKS.some((check) => declared(corpus, check)
      .some(({node}) => exposed(node, [glob]))))
    .map((glob) => glob.pattern)
}

module.exports = {
  REFERENCES,
  kinded,
  lintByCorpus,
  names,
  unexposed,
}
