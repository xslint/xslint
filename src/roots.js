/*
 * SPDX-FileCopyrightText: Copyright (c) 2025-2026 Max Trunnikov
 * SPDX-License-Identifier: MIT
 */

/*
 * Where a transformation starts: the templates matching the root of the
 * document, the modules a processor enters, and the whole tree each one
 * reaches. Each was one linter's question until another asked it too, and a
 * linter requires no other, so they stand in the core (#1004, #208). A module
 * is entered where the document node reaches it, and the built-in rule hands
 * that node's children on, so a default-mode template taking whatever element
 * stands at the top is a place too (#1046); one naming elements is not, nor is
 * a named one. A layer pulling in the module holding the place starts there as
 * well, the way a customization layer runs its base's root template (#1299).
 */

const {expressionsOf, whole} = require('./attributes')
const {conditional} = require('./conditions')
const {attributeOf} = require('./expressions')
const {superseded} = require('./import-graph')
const {gathered, isValid, parseOf, tokensOf} = require('./syntax')
const {GAP, TOKENS, TRIVIA} = require('./tokens')
const {holding, named} = require('./tree')
const {XSLT} = require('./xsl-version')
const path = require('path')

/**
 * The local name of the template XSLT 3.0 enters a stylesheet at when none is
 * asked for, in the XSLT namespace.
 * @type {string}
 */
const INITIAL = 'initial-template'

/**
 * The modes a template is in when the initial mode is the default one: none
 * named at all, or one of these among the modes it names, `#unnamed` being
 * the mode XSLT 3.0 starts in where no `default-mode` says otherwise.
 * @type {Array.<string>}
 */
const DEFAULTS = ['#default', '#unnamed', '#all']

/**
 * The node tests, spelled as their solid tokens, that every element answers.
 * @type {Array.<string>}
 */
const EVERY = ['*', 'node()', 'element()', 'element(*)']

/**
 * The token types a name test is spelled with, a wildcard standing for either
 * half of the name and a URI for its prefix.
 * @type {Array.<string>}
 */
const NAMING = [TOKENS.NAME, TOKENS.MULTI, TOKENS.COLON, TOKENS.URI]

/**
 * The XSLT elements pulling in another module.
 * @type {Array.<string>}
 */
const PULLS = ['import', 'include']

/**
 * Whether the pattern matches the root of the document. A pattern is a union
 * of branches, and the root is a branch holding no step at all, as `match="/"`
 * and one arm of `match="/ | alpha"` do, or one holding the lone kind test
 * `document-node(...)`, a bare `document-node` being an element name (#1352).
 * The pattern `match="/alpha"` opens with `/` and still matches no root.
 * @param {{node: Node, expression: string, pattern: boolean}} found - The
 *  pattern, whole, as `expressionsOf` yields it
 * @return {boolean} - True when the root is one of the nodes it matches
 */
const rooted = function(found) {
  return gathered(found, ['branch']).some((branch) => {
    const [head, next] = tokensOf(found, branch)
      .filter((token) => !TRIVIA.includes(token.type))
    return branch.children.length === 0 || (
      branch.children.length === 1 && head.value === 'document-node' &&
        next?.type === TOKENS.LPAREN
    )
  })
}

/**
 * Whether the template is in the mode a transformation starts in, in either
 * spelling of its `mode`.
 * @param {Element} template - An `xsl:template`
 * @return {boolean} - True when the default mode is one of its modes
 */
const unmoded = function(template) {
  const modes = attributeOf(template, 'mode').split(new RegExp(`${GAP}+`))
  return modes.every((mode) => mode === '') ||
    modes.some((mode) => DEFAULTS.includes(mode))
}

/**
 * The node test of a step, as its solid tokens: the axis left out, which a
 * pattern allows only where it adds nothing here, and the predicates too.
 * @param {{node: Node, expression: string, pattern: boolean}} found - Record
 * @param {object} step - A `step` of its tree
 * @return {Array.<{type: string, value: string}>} - The tokens of the test
 */
const testOf = function(found, step) {
  const solid = tokensOf(found, step)
    .filter((token) => !TRIVIA.includes(token.type) &&
      token.type !== TOKENS.CHILD)
  let cut = solid.findIndex((token) => token.type === TOKENS.LBRACKET)
  if (cut < 0) {
    cut = solid.length
  }
  return solid.slice(0, cut)
}

/**
 * Whether every element answers the node test of a step.
 * @param {{node: Node, expression: string, pattern: boolean}} found - Record
 * @param {object} step - A `step` of its tree
 * @return {boolean} - True when the test admits any element
 */
const universal = function(found, step) {
  return EVERY.includes(testOf(found, step).map((one) => one.value).join(''))
}

/**
 * Whether the pattern takes the element at the top of the document: a branch
 * of it, and not one in brackets, holding one step and no predicate that every
 * element answers, or one name test opening at the root (#1046).
 * @param {{node: Node, expression: string, pattern: boolean}} found - The
 *  pattern, whole, as `expressionsOf` yields it
 * @return {boolean} - True when a branch of it takes that element
 */
const topmost = function(found) {
  let branches = [parseOf(found).tree]
  if (branches[0].kind === 'pattern') {
    branches = branches[0].children
  }
  return branches.some((branch) => {
    const step = branch.children[0]
    return branch.children.length === 1 && (
      (step.children.length === 0 && universal(found, step)) ||
      (tokensOf(found, branch).find(
        (token) => !TRIVIA.includes(token.type),
      ).type === TOKENS.SLASH &&
        testOf(found, step).every((one) => NAMING.includes(one.type)))
    )
  })
}

/**
 * Every template of the stylesheet whose pattern passes the test. A pattern
 * the grammar refuses is passed over: what it would match cannot be read, and
 * the same run already reports it as invalid.
 * @param {Document} xsl - XSL document parsed as {@link Document}
 * @param {function(object): boolean} test - What the pattern is asked
 * @return {Array.<Element>} - The templates found
 */
const matching = function(xsl, test) {
  return expressionsOf(xsl)
    .filter(
      (found) => whole(found, 'match') &&
        holding(found.node).localName === 'template' &&
        holding(found.node).namespaceURI === XSLT &&
        isValid(found) && test(found),
    )
    .map((found) => holding(found.node))
}

/**
 * Every template of the stylesheet whose pattern matches the root.
 * @param {Document} xsl - XSL document parsed as {@link Document}
 * @return {Array.<Element>} - The root templates found
 */
const roots = function(xsl) {
  return matching(xsl, rooted)
}

/**
 * Whether the template is named `xsl:initial-template`, under whatever prefix
 * the document binds to XSLT and in either spelling of the attribute.
 * @param {Element} template - An `xsl:template`
 * @return {boolean} - True when a processor enters the stylesheet there
 */
const initial = function(template) {
  const [prefix, local] = attributeOf(template, 'name').split(':')
  return local === INITIAL && template.lookupNamespaceURI(prefix) === XSLT
}

/**
 * Whether a transformation can start at a template of the module's own: one
 * matches the root of the document, or is the initial one (#1004), or takes
 * the element at the top of it in the default mode (#1046).
 * @param {Document} xsl - XSL document parsed as {@link Document}
 * @return {boolean} - True when one of its templates is such a place
 */
const entered = function(xsl) {
  return roots(xsl).length > 0 ||
    (named(xsl).buckets.get(`${XSLT} template`) ?? []).some(initial) ||
    matching(xsl, topmost).some(unmoded)
}

/**
 * The modules a transformation starts at: each one nothing in the corpus pulls
 * in whose own templates hold a place it is entered at, or whose imports and
 * includes reach one that does, save one a build runs another in place of
 * (#1299). One walk back from the modules entered of their own accord, never
 * one per file.
 * @param {Array.<{file: string, xsl: Document}>} corpus - Parsed stylesheets
 * @param {Map.<string, Array.<string>>} next - What each file pulls in
 * @param {Set.<string>} spent - The modules a build runs another in place of
 * @return {Set.<string>} - The normalized paths of the entry points
 */
const entries = function(corpus, next, spent) {
  const back = new Map()
  for (const [file, pulled] of next) {
    for (const one of pulled) {
      back.set(one, (back.get(one) ?? []).concat([file]))
    }
  }
  const reached = new Set(
    corpus
      .filter(({xsl}) => entered(xsl))
      .map(({file}) => path.normalize(file)),
  )
  const queue = Array.from(reached)
  for (let at = 0; at < queue.length; at++) {
    for (const one of back.get(queue[at]) ?? []) {
      if (!reached.has(one)) {
        reached.add(one)
        queue.push(one)
      }
    }
  }
  return new Set(queue.filter((one) => !back.has(one) && !spent.has(one)))
}

/**
 * Whether a module may draw on one nobody handed over past what its hrefs
 * name: it pulls in one only a processor works out, or it uses a package.
 * @param {Document} xsl - Parsed stylesheet
 * @return {boolean} - True when a declaration may come from outside the corpus
 */
const leaks = function(xsl) {
  const buckets = named(xsl).buckets
  const pulls = PULLS.flatMap((local) => buckets.get(`${XSLT} ${local}`) ?? [])
  return (buckets.get(`${XSLT} use-package`) ?? []).length > 0 ||
    pulls.some((element) => attributeOf(element, 'href') === '')
}

/**
 * The files a module reaches through `xsl:import` and `xsl:include`, itself
 * among them, over an adjacency built once for the corpus.
 * @param {string} file - Where the walk starts
 * @param {Map.<string, Array.<string>>} next - What each file pulls in
 * @return {Set.<string>} - The files of its tree
 */
const reaching = function(file, next) {
  const seen = new Set([file])
  const queue = [file]
  while (queue.length > 0) {
    for (const one of next.get(queue.shift()) ?? []) {
      if (!seen.has(one)) {
        seen.add(one)
        queue.push(one)
      }
    }
  }
  return seen
}

/**
 * What each module of the corpus pulls in that the corpus holds, and the
 * modules drawing on one past it.
 * @param {Array.<{file: string, xsl: Document}>} corpus - Parsed stylesheets
 * @param {Array.<{file: string, to: string, href: string}>} imports - What
 *  `importsOf` reads
 * @return {{next: Map.<string, Array.<string>>, leaky: Set.<string>}} - The
 *  pulls, and the modules leaking
 */
const pullsOf = function(corpus, imports) {
  const held = new Set(corpus.map(({file}) => path.normalize(file)))
  const next = new Map()
  const leaky = new Set()
  for (const edge of imports) {
    if (held.has(edge.to)) {
      next.set(edge.file, (next.get(edge.file) ?? []).concat([edge.to]))
    } else {
      leaky.add(edge.file)
    }
  }
  for (const {file, xsl} of corpus) {
    if (leaks(xsl)) {
      leaky.add(path.normalize(file))
    }
  }
  return {next: next, leaky: leaky}
}

/**
 * The whole trees of the corpus, each the files an entry point reaches, the
 * entry first, an entry being what `entries` names. A tree leaking past the
 * corpus is none, what it reaches being unknown, so a module no whole tree
 * holds is judged by no check reading them.
 * @param {Array.<{file: string, xsl: Document}>} corpus - Parsed stylesheets
 * @param {Array.<{file: string, to: string, href: string}>} imports - What
 *  `importsOf` reads
 * @return {Array.<Array.<string>>} - The files of each whole tree
 */
const wholeOf = function(corpus, imports) {
  const {next, leaky} = pullsOf(corpus, imports)
  const starting = entries(corpus, next, superseded(corpus, imports))
  return corpus
    .map(({file}) => path.normalize(file))
    .filter((file) => starting.has(file))
    .map((file) => Array.from(reaching(file, next)))
    .filter((tree) => !tree.some((one) => leaky.has(one)))
}

/**
 * The trees of the corpus rooted at every module nothing in it pulls in, an
 * entry point or not, the root first, leaking past the corpus or not. A
 * module pulling in another is compiled with it wherever it is compiled at
 * all, so a check sparing a module where a tree also holds some other one may
 * read these, the modules past the corpus only adding to what a tree holds.
 * @param {Array.<{file: string, xsl: Document}>} corpus - Parsed stylesheets
 * @param {Array.<{file: string, to: string, href: string}>} imports - What
 *  `importsOf` reads
 * @return {Array.<Array.<string>>} - The files of each tree
 */
const toppedOf = function(corpus, imports) {
  const {next} = pullsOf(corpus, imports)
  const pulled = new Set(Array.from(next.values()).flat())
  return corpus
    .map(({file}) => path.normalize(file))
    .filter((file) => !pulled.has(file))
    .map((file) => Array.from(reaching(file, next)))
}

/**
 * The modules of a tree a processor surely compiles: its entry, and each
 * module it pulls in along a way where no `xsl:import`, `xsl:include` or
 * module root carries a `use-when` a processor may honour.
 * @param {string} entry - The entry point of the tree
 * @param {Map.<string, Array.<{node: Element, to: string}>>} pulls - What each
 *  module pulls in that the corpus holds
 * @param {Map.<string, Document>} documents - Each module by path
 * @return {Set.<string>} - The modules surely compiled
 */
const surely = function(entry, pulls, documents) {
  const sure = new Set([entry])
  const queue = [entry]
  while (queue.length > 0) {
    const one = queue.shift()
    if (!conditional(documents.get(one).documentElement)) {
      for (const {node, to} of pulls.get(one) ?? []) {
        if (!sure.has(to) && !conditional(node)) {
          sure.add(to)
          queue.push(to)
        }
      }
    }
  }
  return sure
}

/**
 * Whether a processor may leave the element out: it, or an element holding it
 * up to its module's root, carries a `use-when` a processor may honour.
 * @param {Element} element - Any element of a stylesheet
 * @return {boolean} - True when whether it is compiled is not ours to say
 */
const doubtful = function(element) {
  let node = element
  let doubt = false
  while (node?.nodeType === 1 && !doubt) {
    doubt = conditional(node)
    node = node.parentNode
  }
  return doubt
}

module.exports = {
  doubtful,
  entries,
  roots,
  surely,
  toppedOf,
  wholeOf,
}
