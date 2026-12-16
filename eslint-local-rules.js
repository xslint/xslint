/*
 * SPDX-FileCopyrightText: Copyright (c) 2025-2026 Max Trunnikov
 * SPDX-License-Identifier: MIT
 */

const path = require('path')

// How many arguments a caller must supply: every parameter up to the first one
// that carries a default or collects the rest.
const required = function(params) {
  const optional = params.findIndex(
    (par) => par.type === 'AssignmentPattern' || par.type === 'RestElement',
  )
  let count = optional
  if (optional === -1) {
    count = params.length
  }
  return count
}

// The parameter list of the function a binding holds, when that function is
// written out in the very file being linted, or null when it is not.
const written = function(def) {
  let params = null
  if (def.node.type === 'FunctionDeclaration') {
    params = def.node.params
  }
  if (
    def.node.type === 'VariableDeclarator' &&
    def.node.init &&
    (def.node.init.type === 'FunctionExpression' ||
      def.node.init.type === 'ArrowFunctionExpression')
  ) {
    params = def.node.init.params
  }
  return params
}

// The module a `const ... = require('./somewhere')` binding pulls in, loaded
// from disk relative to the file being linted. Only a project-local path is
// followed, so no third-party signature is ever second-guessed, and anything
// that fails to resolve or to load leaves the call unjudged.
const loaded = function(def, from) {
  let init = null
  if (def.node.type === 'VariableDeclarator') {
    init = def.node.init
  }
  let target = null
  if (
    init &&
    init.type === 'CallExpression' &&
    init.callee.name === 'require' &&
    init.arguments.length === 1 &&
    init.arguments[0].type === 'Literal' &&
    typeof init.arguments[0].value === 'string' &&
    init.arguments[0].value.startsWith('.')
  ) {
    try {
      target = require(
        path.resolve(path.dirname(from), init.arguments[0].value),
      )
    } catch {
      target = null
    }
  }
  return target
}

// The name a destructured binding takes out of its module — `defect` out of
// `const {defect} = require('./checks')` — or null when the binding is the
// whole module.
const taken = function(def) {
  let property = null
  if (
    def.node.type === 'VariableDeclarator' &&
    def.node.id.type === 'ObjectPattern'
  ) {
    property = def.node.id.properties.find(
      (pro) => pro.type === 'Property' && pro.value === def.name,
    )
  }
  let name = null
  if (property && property.key.type === 'Identifier') {
    name = property.key.name
  }
  return name
}

// The variable a name resolves to at a scope, respecting shadowing.
const bound = function(scope, name) {
  let found = null
  for (let current = scope; current && !found; current = current.upper) {
    found = current.variables.find((va) => va.name === name) ?? null
  }
  return found
}

// How many parameters the function a loaded module holds under a name takes,
// the module itself when the name is null, or null when that is no function
// or the module never loaded.
const exported = function(target, name) {
  let fun = target
  if (name !== null) {
    fun = target?.[name]
  }
  let arity = null
  if (typeof fun === 'function') {
    arity = fun.length
  }
  return arity
}

// How many arguments the function a variable holds demands, or null when the
// variable holds something this rule cannot read: a value that is not a
// function, one that arrives from outside the project, or a member of a
// binding that is itself only a piece of its module.
const demanded = function(variable, from, key) {
  let arity = null
  if (variable?.defs.length === 1) {
    const def = variable.defs[0]
    let params = null
    if (key === null) {
      params = written(def)
    }
    if (params) {
      arity = required(params)
    }
    if (!params && (key === null || taken(def) === null)) {
      arity = exported(loaded(def, from), key ?? taken(def))
    }
  }
  return arity
}

// Whether a comment is a JSDoc block — `/** ... */` — rather than a plain
// block comment or a line comment, a null standing for nothing there at all.
const documents = function(comment) {
  return (
    comment !== null &&
    comment.type === 'Block' &&
    comment.value.startsWith('*')
  )
}

// The lines a docblock says, its delimiters and leading stars off and its blank
// separators dropped, each paired with the source line it stands on: what a
// reader is charged for, and where to point when there is too much of it.
const worded = function(comment) {
  return comment.value
    .split('\n')
    .map(function(line, index) {
      let text = line.trim()
      if (text.startsWith('*')) {
        text = text.slice(1).trim()
      }
      return {text, at: comment.loc.start.line + index}
    })
    .filter((one) => one.text !== '')
}

// The tags a docblock of ours gives a line of its own to, named without the
// at-sign, since a literal marker is a malformed puzzle to the pdd job. An
// at-sign alone is no test: prose here names @select and @name on every page.
const TAGGED = ['param', 'return', 'type', 'todo', 'throws']

// Whether a line opens a tag entry rather than carrying the prose of one.
const tagging = function(text) {
  return text.startsWith('@') && TAGGED.includes(text.split(' ')[0].slice(1))
}

// What a block says, parted into its description and one entry per tag, an
// entry being the tag line and every line it wraps onto: a wrapped @param is
// one thing a reader reads and not three of them. A line naming a tag nobody
// writes is prose and charged as prose, so an unknown one costs the reader
// what it costs rather than buying a fresh allowance.
const parted = function(comment) {
  const entries = []
  worded(comment).forEach(function(one) {
    if (entries.length === 0 || tagging(one.text)) {
      let tag = null
      if (tagging(one.text)) {
        tag = one.text.split(' ')[0]
      }
      entries.push({tag, lines: []})
    }
    entries[entries.length - 1].lines.push(one)
  })
  return entries
}

// Whether a top-level statement only opens a module, a directive such as
// 'use strict', a require binding or an import, which a note below it still
// opens the module above.
const opening = function(statement) {
  let verdict =
    statement.type === 'ImportDeclaration' || Boolean(statement.directive)
  if (statement.type === 'VariableDeclaration') {
    verdict = statement.declarations.every(function(declarator) {
      let init = declarator.init
      while (init && init.type === 'MemberExpression') {
        init = init.object
      }
      return Boolean(
        init &&
          init.type === 'CallExpression' &&
          init.callee.type === 'Identifier' &&
          init.callee.name === 'require',
      )
    })
  }
  return verdict
}

// Whether a top-level statement opens a module and does nothing else a reader
// needs told, a directive or an import binding no name, so a comment beside it
// or above it is the note's.
const idle = function(statement) {
  return (
    Boolean(statement.directive) ||
    (statement.type === 'ImportDeclaration' &&
      statement.specifiers.length === 0)
  )
}

// The two tags of the licence header, spelled at run time so the REUSE job
// does not read this line as one.
const LICENSED = [
  ['SPDX', 'FileCopyrightText'],
  ['SPDX', 'License', 'Identifier'],
].map((parts) => `${parts.join('-')}:`)

// The lines of the note a module opens with: every comment line before the
// first statement that does more than open the module, off any line shared
// with code, bar a licence tag's first line, a shebang, and the docblock of a
// statement in that region (#1147).
const noted = function(source) {
  const directives = source.getInlineConfigNodes()
  const body = source.ast.body
  const reach = body.findIndex((statement) => !opening(statement))
  let region = body
  let bound = Infinity
  if (reach >= 0) {
    region = body.slice(0, reach + 1)
    bound = body[reach].range[0]
  }
  const owned = region
    .filter((statement) => !idle(statement))
    .map(
      (statement) =>
        source
          .getCommentsBefore(statement)
          .filter((comment) => !directives.includes(comment))
          .at(-1) ?? null,
    )
    .filter(documents)
  const prologue = body
    .filter(idle)
    .map((statement) => statement.range)
  const coded = new Set(
    source.ast.tokens
      .filter((token) =>
        prologue.every(
          ([start, end]) => token.range[0] < start || token.range[1] > end,
        ),
      )
      .flatMap((token) => [token.loc.start.line, token.loc.end.line]),
  )
  const said = source
    .getAllComments()
    .filter((comment) => comment.range[1] <= bound && !owned.includes(comment))
    .flatMap(function(comment) {
      let lines = worded(comment)
      if (comment.type === 'Shebang') {
        lines = lines.slice(1)
      }
      return lines
    })
    .filter((one) => !coded.has(one.at))
  const licence = LICENSED.map((tag) =>
    said.find((one) => one.text.startsWith(tag)),
  )
  return said.filter((one) => !licence.includes(one))
}

// The runs of plain comment lines below a module's opening note: adjacent `//`
// lines make one, a plain block makes one alone, and a comment beside code or
// an ESLint directive makes none.
const running = function(source) {
  const directives = source.getInlineConfigNodes()
  const reach = source.ast.body.find((statement) => !opening(statement))
  const bound = reach?.range[0] ?? Infinity
  const coded = new Set(
    source.ast.tokens.flatMap((token) => [
      token.loc.start.line,
      token.loc.end.line,
    ]),
  )
  const runs = []
  let last = null
  source
    .getAllComments()
    .filter((comment) => ['Line', 'Block'].includes(comment.type))
    .filter(
      (comment) =>
        comment.range[0] > bound &&
        !documents(comment) &&
        !directives.includes(comment) &&
        !coded.has(comment.loc.start.line) &&
        !coded.has(comment.loc.end.line),
    )
    .forEach(function(comment) {
      if (
        comment.type === 'Line' &&
        last?.type === 'Line' &&
        last.loc.end.line + 1 === comment.loc.start.line
      ) {
        runs[runs.length - 1] = runs[runs.length - 1].concat(worded(comment))
      } else {
        runs.push(worded(comment))
      }
      last = comment
    })
  return runs
}

// A project-local ESLint plugin, unit-tested in test/eslint-local-rules.test.js
// with RuleTester. Its rules ask what no no-restricted-syntax selector can: a
// name against the next return, an arity against a declaration, the function a
// return belongs to, or the lines of a comment, which is no node (#832, #1047,
// #1147, #1050).

// The operands a chain of `+` adds up, left to right, which JavaScript nests
// on the left: a parenthesised sum on the right stays one operand.
const summed = function(node) {
  let operands = [node]
  if (node.type === 'BinaryExpression' && node.operator === '+') {
    operands = [...summed(node.left), node.right]
  }
  return operands
}

// Whether an operand is text written out in the source.
const textual = function(node) {
  return (
    node.type === 'TemplateLiteral' ||
    (node.type === 'Literal' && typeof node.value === 'string')
  )
}

// Whether a value is a named function expression, which evaluates nothing and
// keeps its name wherever it is written, so the object of a property target
// read before it cannot tell the difference.
const inert = function(node) {
  return node?.type === 'FunctionExpression' && Boolean(node.id)
}

module.exports = {
  rules: {
    'no-redundant-return-variable': {
      meta: {
        type: 'suggestion',
        docs: {
          description:
            [
              'disallow a variable that only exists to be returned, assigned',
              'or bound next',
            ].join(' '),
        },
        messages: {
          redundant:
            [
              'Return the expression directly instead of binding it to a',
              'variable first',
            ].join(' '),
          carried:
            [
              'Write the expression where the next statement reads it instead',
              'of binding it to a variable first',
            ].join(' '),
        },
      },
      create(context) {
        return {
          VariableDeclaration(node) {
            let siblings = []
            if (
              ['Program', 'BlockStatement', 'StaticBlock']
                .includes(node.parent.type)
            ) {
              siblings = node.parent.body
            }
            if (node.parent.type === 'SwitchCase') {
              siblings = node.parent.consequent
            }
            const next = siblings[siblings.indexOf(node) + 1]
            const declared = node.declarations[0]
            let targets = []
            if (next && next.type === 'VariableDeclaration') {
              targets = next.declarations
                .filter((each) => each.init)
                .slice(0, 1)
                .map((each) => each.init)
            }
            if (
              next &&
              next.type === 'ExpressionStatement' &&
              next.expression.type === 'AssignmentExpression' &&
              next.expression.operator === '=' &&
              (next.expression.left.type === 'Identifier' ||
                inert(declared.init))
            ) {
              targets = [next.expression.right]
            }
            const reads = context.sourceCode
              .getDeclaredVariables(declared)
              .flatMap((variable) => variable.references)
              .filter((reference) => reference.isRead())
            if (
              node.kind === 'const' &&
              node.declarations.length === 1 &&
              declared.id.type === 'Identifier' &&
              reads.length === 1 &&
              targets.includes(reads[0].identifier)
            ) {
              context.report({node, messageId: 'carried'})
            }
          },
          ReturnStatement(node) {
            const block = node.parent
            if (
              !node.argument ||
              node.argument.type !== 'Identifier' ||
              block.type !== 'BlockStatement'
            ) {
              return
            }
            const prev = block.body[block.body.indexOf(node) - 1]
            if (
              prev &&
              prev.type === 'VariableDeclaration' &&
              prev.declarations.length === 1 &&
              prev.declarations[0].id.type === 'Identifier' &&
              prev.declarations[0].id.name === node.argument.name
            ) {
              context.report({node: prev, messageId: 'redundant'})
            }
          },
        }
      },
    },
    'no-missing-arguments': {
      meta: {
        type: 'problem',
        docs: {
          description:
            'disallow a call that leaves out an argument the callee demands',
        },
        messages: {
          missing:
            [
              'Pass every argument of \'{{name}}\': {{expected}} expected,',
              '{{given}} given',
            ].join(' '),
        },
      },
      create(context) {
        return {
          CallExpression(node) {
            const callee = node.callee
            const named =
              callee.type === 'Identifier' ||
              (callee.type === 'MemberExpression' &&
                !callee.computed &&
                callee.object.type === 'Identifier' &&
                callee.property.type === 'Identifier')
            if (
              !named ||
              node.arguments.some((arg) => arg.type === 'SpreadElement')
            ) {
              return
            }
            let holder = callee
            let key = null
            if (callee.type !== 'Identifier') {
              holder = callee.object
              key = callee.property.name
            }
            const expected = demanded(
              bound(context.sourceCode.getScope(node), holder.name),
              context.filename,
              key,
            )
            if (expected !== null && node.arguments.length < expected) {
              context.report({
                node,
                messageId: 'missing',
                data: {
                  name: context.sourceCode.getText(callee),
                  expected,
                  given: node.arguments.length,
                },
              })
            }
          },
        }
      },
    },
    'no-orphan-docblock': {
      meta: {
        type: 'problem',
        docs: {
          description: 'disallow a JSDoc block with no declaration under it',
        },
        messages: {
          orphan:
            [
              'This block documents nothing: another JSDoc block stands where',
              'the declaration it describes should be, so whatever it',
              'documented has gone and the block outlived it',
            ].join(' '),
        },
      },
      create(context) {
        const source = context.sourceCode
        return {
          Program() {
            source
              .getAllComments()
              .filter(
                (comment) =>
                  documents(comment) &&
                  documents(
                    source.getTokenAfter(comment, {includeComments: true}),
                  ),
              )
              .forEach((comment) =>
                context.report({node: comment, messageId: 'orphan'}),
              )
          },
        }
      },
    },
    'no-sprawling-docblock': {
      meta: {
        type: 'suggestion',
        docs: {
          description: 'cap how many lines a JSDoc block, a run of plain comments, or the note a module opens with, may spend',
        },
        messages: {
          sprawling:
            [
              'Cut this description to {{max}} lines or fewer: it spends',
              '{{spent}}, and the ticket it cites is where the derivation',
              'stays recoverable',
            ].join(' '),
          wordy:
            'Cut \'{{tag}}\' to {{max}} lines or fewer: it spends {{spent}}',
          running:
            [
              'Cut this run of comment lines to {{max}} lines or fewer: it',
              'spends {{spent}}, and the ticket it cites is where the',
              'derivation stays recoverable',
            ].join(' '),
          noted:
            [
              'Cut the note this module opens with to {{max}} lines or fewer:',
              'it spends {{spent}}, and the ticket it cites is where the',
              'derivation stays recoverable',
            ].join(' '),
        },
        schema: [
          {
            type: 'object',
            properties: {
              description: {type: 'integer', minimum: 1},
              tag: {type: 'integer', minimum: 1},
              top: {type: 'integer', minimum: 1},
              run: {type: 'integer', minimum: 1},
            },
            additionalProperties: false,
          },
        ],
      },
      create(context) {
        const caps = {
          description: 5,
          tag: 3,
          top: 10,
          run: 5,
          ...context.options[0],
        }
        return {
          Program() {
            context.sourceCode
              .getAllComments()
              .filter(documents)
              .flatMap(parted)
              .forEach(function(entry) {
                let max = caps.description
                let messageId = 'sprawling'
                if (entry.tag !== null) {
                  max = caps.tag
                  messageId = 'wordy'
                }
                if (entry.lines.length > max) {
                  context.report({
                    loc: {line: entry.lines[max].at, column: 0},
                    messageId,
                    data: {max, spent: entry.lines.length, tag: entry.tag},
                  })
                }
              })
            running(context.sourceCode)
              .filter((run) => run.length > caps.run)
              .forEach((run) =>
                context.report({
                  loc: {line: run[caps.run].at, column: 0},
                  messageId: 'running',
                  data: {max: caps.run, spent: run.length},
                }),
              )
            const note = noted(context.sourceCode)
            if (note.length > caps.top) {
              context.report({
                loc: {line: note[caps.top].at, column: 0},
                messageId: 'noted',
                data: {max: caps.top, spent: note.length},
              })
            }
          },
        }
      },
    },
    'no-wrapped-concatenation': {
      meta: {
        type: 'suggestion',
        docs: {
          description: 'disallow a string chained with \'+\' across lines',
        },
        messages: {
          wrapped: [
            'Join the pieces of this string from an array rather than',
            'chaining them with \'+\' across lines',
          ].join(' '),
        },
      },
      create(context) {
        return {
          'BinaryExpression[operator="+"]'(node) {
            const parent = node.parent
            const operands = summed(node)
            if (
              !(
                parent.type === 'BinaryExpression' &&
                parent.operator === '+' &&
                parent.left === node
              ) &&
              operands.some(textual) &&
              operands
                .slice(1)
                .some(
                  (operand, idx) =>
                    operand.loc.start.line !== operands[idx].loc.end.line,
                )
            ) {
              context.report({node, messageId: 'wrapped'})
            }
          },
        }
      },
    },
    'no-multiple-returns': {
      meta: {
        type: 'suggestion',
        docs: {
          description: 'disallow more than one return statement in a function',
        },
        messages: {
          multiple:
            [
              'Return once from a function; let the branching decide the',
              'value, not the exit',
            ].join(' '),
        },
      },
      create(context) {
        const walked = []
        const entered = function() {
          walked.push([])
        }
        const exited = function() {
          walked
            .pop()
            .slice(1)
            .forEach(
              (ret) => context.report({node: ret, messageId: 'multiple'}),
            )
        }
        return {
          'FunctionDeclaration': entered,
          'FunctionExpression': entered,
          'ArrowFunctionExpression': entered,
          'FunctionDeclaration:exit': exited,
          'FunctionExpression:exit': exited,
          'ArrowFunctionExpression:exit': exited,
          ReturnStatement(node) {
            if (walked.length > 0) {
              walked[walked.length - 1].push(node)
            }
          },
        }
      },
    },
  },
}
