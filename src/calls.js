/*
 * SPDX-FileCopyrightText: Copyright (c) 2025-2026 Max Trunnikov
 * SPDX-License-Identifier: MIT
 */

/*
 * What a stylesheet function is called by and what calls it: the expanded
 * name and arity a declaration answers to, and the calls a parsed expression
 * makes. A corpus check reading usages against declarations and a linter
 * reading each call against the functions its tree declares both ask it, and
 * a linter requires no other, so it stands in the core (#208).
 */

const {EDGES, attributeOf} = require('./expressions')
const {FUNCTIONS} = require('./syntax')
const {holding} = require('./tree')
const {TOKENS, TRIVIA} = require('./tokens')
const {XSLT} = require('./xsl-version')

/**
 * A function's name as XPath compares it, the namespace its prefix is bound
 * to at the node spelling it and the local name, so `g:twice` calls `f:twice`
 * where both prefixes name one URI. An unprefixed name is a standard one, and
 * a prefix bound nowhere stays itself rather than meeting any other (#1008).
 * A braced `Q{uri}local` names its namespace outright (#1073).
 * @param {Node} node - The node the name is spelled at
 * @param {string} spelled - The name as written
 * @return {string} - The expanded name, `{uri}local`
 */
const expanded = function(node, spelled) {
  const colon = spelled.indexOf(':')
  let name = `{${FUNCTIONS}}${spelled.slice(colon + 1)}`
  if (spelled.startsWith('Q{')) {
    name = spelled.slice(1)
  } else if (colon > 0) {
    const prefix = spelled.slice(0, colon)
    const uri = holding(node).lookupNamespaceURI(prefix) ?? `${prefix}:`
    name = `{${uri}}${spelled.slice(colon + 1)}`
  }
  return name
}

/**
 * The spellings that make a function's parameter optional, which XSLT 4.0
 * allows and which lets one declaration answer calls of more than one arity.
 * @type {Array.<string>}
 */
const OPTIONAL = ['no', 'false', '0']

/**
 * The kinds of node a parse spells a call of a named function with: a static
 * call, and the named function reference XSLT 3.0 writes `f:x#2`.
 * @type {Array.<string>}
 */
const CALLS = ['call', 'reference']

/**
 * The significant tokens a node of a parse spans.
 * @param {{tokens: Array}} parse - What a parse answered
 * @param {object} node - A node of its tree
 * @return {Array.<object>} - The tokens, trivia left out
 */
const spelledOf = function(parse, node) {
  return parse.tokens.slice(node.from, node.to)
    .filter(({type}) => !TRIVIA.includes(type))
}

/**
 * The expanded name a run of tokens opens with, braced or prefixed.
 * @param {object} found - The record the tokens are read from
 * @param {Array.<object>} spelled - The significant tokens
 * @return {string} - The expanded name, `{uri}local`
 */
const nameOf = function(found, spelled) {
  let name = expanded(found.node, spelled[0].value)
  if (spelled[0].type === TOKENS.URI) {
    name = `{${spelled[0].value.slice(2, -1)}}${spelled[1].value}`
  }
  return name
}

/**
 * Whether an arrow applies a function named in the stylesheet, rather than
 * one a variable holds or an expression in brackets yields: the token behind
 * the arrow is then the name itself and no `$`.
 * @param {{tokens: Array}} parse - What a parse answered
 * @param {object} arrow - An arrow node of its tree
 * @return {boolean} - True when a static name stands on its right
 */
const statically = function(parse, arrow) {
  const behind = spelledOf(parse, arrow.children[0]).length + 1
  return arrow.children[1].kind === 'name' &&
    spelledOf(parse, arrow)[behind].type !== TOKENS.DOLLAR
}

/**
 * The calls one parsed record makes, each keyed by its expanded name and its
 * arity: a static call counts the arguments the parse separated, so a binding
 * clause's commas are no separators, a named reference `f:x#2` names its
 * arity outright, and an arrow counts what stands on its left as one (#1008).
 * @param {object} found - The record
 * @param {{tokens: Array, tree: object}} parse - What its parse answered
 * @return {Array.<{key: string, node: object}>} - Its calls, each as
 *  `{uri}local#arity` and the node of the tree it begins at
 */
const called = function(found, parse) {
  const calls = []
  /**
   * Key this node when it calls a function, then the nodes below it.
   * @param {object} node - A node of the tree
   */
  const visit = function(node) {
    if (CALLS.includes(node.kind)) {
      const spelled = spelledOf(parse, node)
      let arity = node.children.length
      if (node.kind === 'reference') {
        arity = Number(spelled[spelled.length - 1].value)
      }
      calls.push({key: `${nameOf(found, spelled)}#${arity}`, node: node})
    } else if (node.kind === 'arrow' && statically(parse, node)) {
      calls.push({
        key: [
          `${nameOf(found, spelledOf(parse, node.children[1]))}`,
          `#${node.children.length - 1}`,
        ].join(''),
        node: node.children[1],
      })
    }
    node.children.forEach(visit)
  }
  visit(parse.tree)
  return calls
}


/**
 * The calls a declaration answers to, each as its expanded name and an arity
 * its parameters allow, one XSLT 4.0 marks optional lowering the floor. The
 * name loses the gaps at its edges, as a processor strips them (#1487).
 * @param {Element} declaration - An `xsl:function`
 * @return {Array.<string>} - Its keys, as `{uri}local#arity`
 */
const answering = function(declaration) {
  const name = expanded(
    declaration, attributeOf(declaration, 'name').replace(EDGES, ''),
  )
  const params = Array.from(declaration.childNodes).filter((node) =>
    node.namespaceURI === XSLT && node.localName === 'param')
  const required = params.filter((node) =>
    !OPTIONAL.includes(attributeOf(node, 'required').trim()))
  return [required.length]
    .concat(params.slice(required.length)
      .map((node, at) => required.length + at + 1))
    .map((arity) => `${name}#${arity}`)
}

module.exports = {
  answering,
  called,
  expanded,
}
