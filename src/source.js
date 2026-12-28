/*
 * SPDX-FileCopyrightText: Copyright (c) 2025-2026 Max Trunnikov
 * SPDX-License-Identifier: MIT
 */

const {GAP, NAMING, WHITESPACE} = require('./tokens')

/**
 * The named XML entities the source may spell a character with.
 * @type {{[name: string]: string}}
 */
const NAMED = {lt: '<', gt: '>', amp: '&', quot: '"', apos: '\''}

/**
 * The two spellings XML gives a numeric character reference, each beside the
 * base its digits are read in. The `x` is lower case alone, so a `&#X41;` is a
 * reference nothing places.
 * @type {Array.<{spelling: RegExp, base: number}>}
 */
const NUMBERED = [
  {spelling: /^#([0-9]+)$/, base: 10},
  {spelling: /^#x([0-9a-fA-F]+)$/, base: 16},
]

/**
 * The highest code point there is, past which a reference stands for no
 * character at all and answers as one nothing places rather than throwing.
 * @type {number}
 */
const HIGHEST = 0x10FFFF

/**
 * The byte order mark, which `parted` holds aside.
 * @type {string}
 */
const MARK = '\uFEFF'

/**
 * The mark the text opens with, and the text behind it. XML admits a byte order
 * mark in front of the declaration as a signature of the encoding, so no
 * position is counted in it and a rewritten file opens on it again rather than
 * losing three bytes to a tidy-up. Only a leading one: further in, the
 * character is a legal ZERO WIDTH NO-BREAK SPACE (#877).
 * @param {string} text - Source text as it was read
 * @return {{mark: string, text: string}} - The mark, and the text behind it
 */
const parted = function(text) {
  let read = {mark: '', text: text}
  if (text.startsWith(MARK)) {
    read = {mark: MARK, text: text.slice(MARK.length)}
  }
  return read
}

/**
 * The three spellings of a line ending XML 1.0 §2.11 recognises, which a parser
 * counts alike when it numbers lines — so a walk that honours only `\n` would
 * disagree with the line a node reports itself on.
 * @type {RegExp}
 */
const ENDINGS = /\r\n|\r|\n/g

/**
 * The text indexed most recently and where its lines begin. Positions are
 * asked for one source at a time — every defect in a file, then every fix in
 * it — so remembering the last one spares the rescan without keeping any
 * earlier source alive, which a table of every text ever seen would do to an
 * embedder linting a buffer per keystroke (#336).
 * @type {{text: ?string, offsets: Array.<number>}}
 */
const LAST = {text: null, offsets: []}

/**
 * The offset each line of the given text starts at, computed once per text.
 * @param {string} text - Source text
 * @return {Array.<number>} - Zero-based offset of every line's first character
 */
const starts = function(text) {
  if (LAST.text !== text) {
    LAST.text = text
    LAST.offsets = [0].concat(
      [...text.matchAll(ENDINGS)].map((end) => end.index + end[0].length),
    )
  }
  return LAST.offsets
}

/**
 * Absolute offset in a text of a one-based line and column.
 * @param {string} text - Source text
 * @param {number} line - One-based line number
 * @param {number} col - One-based column number
 * @return {number} - Zero-based offset into the text
 */
const offsetAt = function(text, line, col) {
  return starts(text)[line - 1] + col - 1
}

/**
 * The one-based line and column of an absolute offset, which is the reverse of
 * {@link offsetAt} and the shape a defect is reported in.
 * @param {string} text - Source text
 * @param {number} at - Zero-based offset into the text
 * @return {{line: number, pos: number}} - Where that offset stands
 */
const placeAt = function(text, at) {
  const lines = starts(text)
  let line = 0
  while (line + 1 < lines.length && lines[line + 1] <= at) {
    line += 1
  }
  return {line: line + 1, pos: at - lines[line] + 1}
}

/**
 * The character a reference between the `&` and the `;` stands for: one of the
 * five names XML predefines, or the code point a numeric one numbers, decimal
 * or hexadecimal. A reference this cannot place answers `undefined`, so a
 * match over it fails rather than standing on a character nobody wrote (#983).
 * @param {string} name - The text between the `&` and the `;`
 * @return {(string|undefined)} - The character it stands for, or undefined
 */
const referenced = function(name) {
  let read = NAMED[name]
  for (const numbered of NUMBERED) {
    const digits = name.match(numbered.spelling)
    if (digits !== null) {
      const code = parseInt(digits[1], numbered.base)
      if (code <= HIGHEST) {
        read = String.fromCodePoint(code)
      }
    }
  }
  return read
}

/**
 * The decoded character at a raw offset and the offset just past it. A
 * reference reads as the character `referenced` places it at, and a line
 * ending as the `\n` a parser turns it into, so a CRLF source is one character
 * two offsets wide. A reference nothing closes yields `undefined`, so a match
 * over it fails and the caller backs off.
 * @param {string} content - Raw source text
 * @param {number} at - Zero-based offset to read from
 * @return {[(string|undefined), number]} - The decoded character (or undefined)
 *  and the next raw offset
 */
const character = function(content, at) {
  let read = [content[at], at + 1]
  if (content[at] === '&') {
    const closing = content.indexOf(';', at)
    read = [undefined, at + 1]
    if (closing >= 0) {
      read = [referenced(content.slice(at + 1, closing)), closing + 1]
    }
  } else if (content[at] === '\r') {
    read = ['\n', at + 1]
    if (content[at + 1] === '\n') {
      read = ['\n', at + 2]
    }
  }
  return read
}

/**
 * The value an attribute literal parses to, each reference read as the
 * character it stands for, or nothing where one names an entity no walk of
 * the raw text can place.
 * @param {string} literal - The value between the quotes, as written
 * @return {Array.<string>} - The value it parses to, or nothing
 */
const parsedOf = function(literal) {
  const read = []
  let at = 0
  while (at < literal.length) {
    const [char, next] = character(literal, at)
    read.push(char)
    at = next
  }
  let parsed = [read.join('')]
  if (read.includes(undefined)) {
    parsed = []
  }
  return parsed
}

/**
 * The raw offset reached after skipping that many decoded characters, so an
 * offset into a parsed value maps back to its true place even when an entity
 * ahead of it is several characters wide. Where the span holds no `&` and no
 * `\r` the answer is the count itself, the first wide one always sitting
 * inside it. A count below zero answers `at`.
 * @param {string} content - Raw source text
 * @param {number} at - Zero-based offset to start from
 * @param {number} count - Number of decoded characters to skip
 * @return {number} - The raw offset after `count` decoded characters
 */
const skip = function(content, at, count) {
  const ahead = content.slice(at, at + count)
  let raw = at + count
  if (count < 0 || ahead.includes('&') || ahead.includes('\r')) {
    raw = at
    for (let seen = 0; seen < count; seen++) {
      raw = character(content, raw)[1]
    }
  }
  return raw
}

/**
 * An `&` standing in a parsed value, whichever reference the source spelled it
 * with.
 * @type {RegExp}
 */
const AMPERSAND = /&/g

/**
 * The run of source one node spans: an attribute value from past the quote
 * opening it up to the one closing it, or a text node up to the `<` ending it.
 * @param {string} str - XML source
 * @param {Node} node - The attribute or text node spanning the run
 * @param {boolean} data - Whether the run is character data
 * @return {{at: number, stop: string}} - Its first offset, and what ends it
 */
const stretch = function(str, node, data) {
  const opening = offsetAt(str, node.lineNumber, node.columnNumber)
  let run = {at: opening, stop: '<'}
  if (!data) {
    run = {at: opening + 1, stop: str[opening]}
  }
  return run
}

/**
 * The offsets into a node's value where a reference the source spells opens.
 * `&amp;`, `&#38;` and `&#x26;` parse to an `&` opening none, so `&amp;x;` is
 * the text `&x;` and never the entity `x` (#1565). The `&`s of the value come
 * in the order of the references in its run that read as one, so each answers
 * for its own.
 * @param {string} str - XML source
 * @param {Node} node - The attribute or text node spanning the run
 * @param {boolean} data - Whether the run is character data
 * @return {Set.<number>} - Offsets into the value of each `&` the source spells
 */
const genuine = function(str, node, data) {
  const run = stretch(str, node, data)
  const spelt = []
  let at = run.at
  while (at < str.length && str[at] !== run.stop) {
    const [char, next] = character(str, at)
    if (char === undefined || char === '&') {
      spelt.push(char === undefined)
    }
    at = next
  }
  return new Set(
    [...node.nodeValue.matchAll(AMPERSAND)]
      .filter((match, index) => spelt[index])
      .map((match) => match.index),
  )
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
 * A character outside the Char production of XML 1.0.
 * @type {RegExp}
 */
const UNCHARTED = /[^\t\n\r\x20-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/u

/**
 * What the Char production of each XML version keeps out of a document, as
 * itself anywhere in the text and behind a character reference. XML 1.0 keeps
 * both out alike; XML 1.1 admits a reference to every control character but
 * NUL and holds the C0 and C1 controls out as themselves, next line aside
 * (#1524).
 * @type {{[version: string]: {held: RegExp, referenced: RegExp}}}
 */
const CHARTERS = {
  '1.0': {held: UNCHARTED, referenced: UNCHARTED},
  '1.1': {
    held: /[^\t\n\r\x20-\x7E\x85\xA0-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/u,
    referenced: /[\0\uD800-\uDFFF\uFFFE\uFFFF]/u,
  },
}

/**
 * An XML declaration naming version 1.1, which a text opens with or lacks.
 * @type {RegExp}
 */
const ELEVENTH = new RegExp(
  `^<\\?xml${GAP}+version${GAP}*=${GAP}*(["'])1\\.1\\1`,
)

/**
 * The characters a text may not hold under the XML version it declares, 1.0
 * where it declares none.
 * @param {string} text - Source text, its byte order mark held aside
 * @return {{version: string, held: RegExp, referenced: RegExp}} - The version,
 *  and what it keeps out as itself and behind a reference
 */
const chartered = function(text) {
  let version = '1.0'
  if (ELEVENTH.test(text)) {
    version = '1.1'
  }
  return {version: version, ...CHARTERS[version]}
}

/**
 * Whether a numeric reference names a character the charter keeps out, a code
 * point past the highest there is among them.
 * @param {string} name - The text between the `&` and the `;`
 * @param {{referenced: RegExp}} charter - What the document's version keeps out
 * @return {boolean} - True when no document of that version may hold it
 */
const outlawed = function(name, charter) {
  const read = referenced(name)
  return read === undefined || charter.referenced.test(read)
}

/**
 * The code point at an offset as Unicode spells it, `U+` and four hexadecimal
 * digits or more, so a complaint names a character no terminal shows.
 * @param {string} text - Source text
 * @param {number} at - Zero-based offset of the character
 * @return {string} - Its notation, such as `U+0000`
 */
const notated = function(text, at) {
  const code = text.codePointAt(at).toString(16).toUpperCase()
  return `U+${code.padStart(4, '0')}`
}

/**
 * A literal, up to the quote that opened it.
 * @type {string}
 */
const QUOTED = `"[^"]*"|'[^']*'`

/**
 * A comment and a processing instruction, each up to the first close.
 * @type {string}
 */
const ASIDE = '<!--.*?-->|<\\?.*?\\?>'

/**
 * One piece of a document type declaration's subset: a gap, a comment or an
 * instruction, a parameter entity reference, whose name is captured, or a
 * declaration, its keyword captured where it is `ENTITY` or `ATTLIST`. A
 * conditional section opening with `<![` is none of them.
 * @type {string}
 */
const MARKUP = [
  GAP,
  ASIDE,
  `%(?<parameter>${NAMING});`,
  `<!(?!\\[)(?<kind>ENTITY|ATTLIST)?(?<body>(?:[^>"']|${QUOTED})*)>`,
].join('|')

/**
 * The pieces of a subset one after another, each a match of `MARKUP`.
 * @type {RegExp}
 */
const PIECES = new RegExp(MARKUP, 'gsu')

/**
 * The run of pieces an external subset opens with, up to the first it does
 * not parse, a conditional section among them.
 * @type {RegExp}
 */
const EXTERNAL = new RegExp(`^(?<subset>(?:${MARKUP})*)`, 'su')

/**
 * The prolog up to the internal subset of its document type declaration,
 * capturing the subset's run of pieces, or nothing where it declares none.
 * @type {RegExp}
 */
const PROLOG = new RegExp([
  `^(?:${ASIDE}|${GAP})*`,
  `(?:<!DOCTYPE${GAP}+[^${WHITESPACE}[>]+`,
  `(?:${GAP}+(?:SYSTEM|PUBLIC${GAP}+(?:${QUOTED}))${GAP}+(?:${QUOTED}))?`,
  `${GAP}*\\[(?<subset>(?:${MARKUP})*))?`,
].join(''), 'su')

/**
 * What an entity declaration holds ahead of a value written inline, which a
 * declaration naming an external identifier lacks, and the value itself.
 * @type {RegExp}
 */
const VALUE = new RegExp(
  `^${GAP}+(?:%${GAP}+)?[^${WHITESPACE}]+${GAP}+(?<value>${QUOTED})`, 'g',
)

/**
 * What a parameter entity declaration holds, its name captured, then the
 * keyword of an external identifier, captured where it stands, and the
 * literal after it, the quotes left out: the system literal naming the file
 * it brings in, or the value it is declared with inline.
 * @type {RegExp}
 */
const SYSTEM = new RegExp([
  `^${GAP}+%${GAP}+(?<name>[^${WHITESPACE}]+)${GAP}+`,
  `(?:(?<external>SYSTEM|PUBLIC${GAP}+(?:${QUOTED}))${GAP}+)?`,
  `(?:"(?<double>[^"]*)"|'(?<single>[^']*)')`,
].join(''), 'g')

/**
 * The system literal each parameter entity of a subset is declared external
 * by, empty for one declared inline, the first declaration of a name binding
 * it as XML binds it, and one a comment holds declaring nothing.
 * @param {Array.<RegExpMatchArray>} pieces - The subset's pieces, in order
 * @return {Map.<string, string>} - Parameter entity names to system literals
 */
const systemsOf = function(pieces) {
  return new Map(pieces
    .filter((piece) => piece.groups.kind === 'ENTITY')
    .flatMap((piece) => [...piece.groups.body.matchAll(SYSTEM)])
    .map(({groups}) => {
      let literal = ''
      if (groups.external) {
        literal = groups.double ?? groups.single
      }
      return [groups.name, literal]
    })
    .reverse())
}

/**
 * The system literal each parameter entity the internal subset of a text
 * declares is bound to, as `systemsOf` binds it, a leading byte order mark
 * held aside, so no file a later or a commented declaration names is read.
 * @param {string} text - Source text
 * @return {Map.<string, string>} - Parameter entity names to system literals
 */
const systemsIn = function(text) {
  return systemsOf(
    [...(PROLOG.exec(parted(text).text).groups.subset ?? '').matchAll(PIECES)])
}

/**
 * What a general entity declaration holds, its name captured, then the value
 * it is declared with inline, the quotes left out, or the external identifier
 * declaring it, captured with the `NDATA` keyword where one makes it unparsed.
 * @type {RegExp}
 */
const GENERAL = new RegExp([
  `^${GAP}+(?<name>${NAMING})${GAP}+`,
  `(?:"(?<double>[^"]*)"|'(?<single>[^']*)'`,
  `|(?<external>SYSTEM|PUBLIC${GAP}+(?:${QUOTED}))${GAP}+(?:${QUOTED})`,
  `(?<unparsed>${GAP}+NDATA)?)?`,
].join(''), 'u')

/**
 * One subset piece, read from where its `lastIndex` stands.
 * @type {RegExp}
 */
const PIECE = new RegExp(MARKUP, 'suy')

/**
 * The opening of a conditional section, read from where its `lastIndex`
 * stands, its keyword captured, or the parameter entity standing for it.
 * @type {RegExp}
 */
const SECTION = new RegExp([
  `<!\\[${GAP}*(?:(?<keyword>INCLUDE|IGNORE)|%(?<parameter>${NAMING});)`,
  `${GAP}*\\[`,
].join(''), 'suy')

/**
 * The opening or the close of a conditional section.
 * @type {RegExp}
 */
const FENCE = /<!\[|\]\]>/g

/**
 * How deep each fence of `FENCE` takes a section skipped.
 * @type {Map.<string, number>}
 */
const DEPTH = new Map([['<![', 1], [']]>', -1]])

/**
 * The keywords of a conditional section, as a parameter entity may pad them.
 * @type {{included: RegExp, ignored: RegExp}}
 */
const KEYWORDS = {
  included: new RegExp(`^${GAP}*INCLUDE${GAP}*$`, 'u'),
  ignored: new RegExp(`^${GAP}*IGNORE${GAP}*$`, 'u'),
}

/**
 * Where an ignored section a text opens before an offset closes, past the
 * sections it nests, or below zero where it never does.
 * @param {string} text - The text holding the section
 * @param {number} from - Offset just past the section's opening
 * @return {number} - Offset just past its close
 */
const skipped = function(text, from) {
  FENCE.lastIndex = from
  let depth = 1
  let fence = FENCE.exec(text)
  while (depth > 0 && fence) {
    depth += DEPTH.get(fence[0])
    if (depth > 0) {
      fence = FENCE.exec(text)
    }
  }
  let end = -1
  if (depth === 0) {
    end = FENCE.lastIndex
  }
  return end
}

/**
 * Binds each entity a declaration piece declares that no declaration before
 * it bound: a general entity to its value, or to none where an external
 * identifier declares it, and a parameter entity to the file or literal it
 * brings. A comment or an instruction declares nothing (#1570).
 * @param {RegExpMatchArray} piece - A piece matched by `MARKUP`
 * @param {{parameters: Map.<string, object>, generals: Map.<string, object>,
 *  expanded: Set.<string>}} bound - What is bound so far, filled in place
 * @param {function(string): string} brought - The text of a system literal
 */
const declare = function(piece, bound, brought) {
  const {kind, body} = piece.groups
  if (kind === 'ENTITY') {
    const general = GENERAL.exec(body)
    if (general && !bound.generals.has(general.groups.name)) {
      bound.generals.set(general.groups.name, general.groups)
    }
    for (const {groups} of body.matchAll(SYSTEM)) {
      let text = groups.double ?? groups.single
      if (groups.external) {
        text = brought(text)
      }
      if (!bound.parameters.has(groups.name)) {
        bound.parameters.set(
          groups.name, {text: text, external: Boolean(groups.external)})
      }
    }
  }
}

/**
 * Where a frame reads on past what stands at its offset: a declaration, a
 * section opening, or a close, an included section counted open on its frame
 * and an ignored one skipped, or below zero where none stands there.
 * @param {{text: string, at: number, open: number}} frame - Where reading is
 * @param {object} bound - What is bound so far, as `declare` fills it
 * @return {number} - Offset reading goes on from
 */
const past = function(frame, bound) {
  SECTION.lastIndex = frame.at
  const section = SECTION.exec(frame.text)
  let next = -1
  if (section) {
    const word = section.groups.keyword ??
      bound.parameters.get(section.groups.parameter)?.text ?? ''
    if (KEYWORDS.included.test(word)) {
      frame.open++
      next = frame.at + section[0].length
    }
    if (KEYWORDS.ignored.test(word)) {
      next = skipped(frame.text, frame.at + section[0].length)
    }
  } else if (frame.open > 0 && frame.text.startsWith(']]>', frame.at)) {
    frame.open--
    next = frame.at + ']]>'.length
  }
  return next
}

/**
 * Binds what a text declares piece by piece, a parameter entity reference
 * reading the text it brings first, once, every name it declares being bound
 * by then. Each text is a frame on one stack, read until `past` stops, so no
 * chain nests a call, and a system literal inside a brought file, relative to
 * that file, brings nothing (#1570).
 * @param {string} text - The subset
 * @param {object} bound - What is bound so far, as `declare` fills it
 * @param {function(string): string} brought - The text of a system literal
 */
const bind = function(text, bound, brought) {
  const frames = [{text: text, at: 0, open: 0, brought: brought}]
  while (frames.length > 0) {
    const frame = frames.at(-1)
    PIECE.lastIndex = frame.at
    const piece = PIECE.exec(frame.text)
    let next = -1
    let nested = []
    if (piece) {
      next = frame.at + piece[0].length
      declare(piece, bound, frame.brought)
      const {parameter} = piece.groups
      if (bound.parameters.has(parameter) && !bound.expanded.has(parameter)) {
        bound.expanded.add(parameter)
        const {text: inside, external} = bound.parameters.get(parameter)
        let read = frame.brought
        if (external) {
          read = () => ''
        }
        nested = [{text: parted(inside).text, at: 0, open: 0, brought: read}]
      }
    }
    if (!piece) {
      next = past(frame, bound)
    }
    if (next >= 0) {
      frame.at = next
    } else {
      frames.pop()
    }
    nested.forEach((one) => frames.push(one))
  }
}

/**
 * The general entities the internal subset of a text declares, each mapped to
 * what its first declaration captures by `GENERAL`, read as a processor reads
 * the subset, `bind` says how, a leading byte order mark held aside.
 * @param {string} text - Source text
 * @param {function(string): string} brought - The text of the file a system
 *  literal names, empty where none was read
 * @return {Map.<string, object>} - General entity names to their declarations
 */
const boundIn = function(text, brought) {
  const bound = {
    parameters: new Map(), generals: new Map(), expanded: new Set(),
  }
  bind(PROLOG.exec(parted(text).text).groups.subset ?? '', bound, brought)
  return bound.generals
}

/**
 * The general entities the internal subset of a text declares inline, each
 * mapped to the value its first declaration gives it, as `boundIn` reads them.
 * One an external identifier declares first is bound, so no later value is.
 * @param {string} text - Source text
 * @param {function(string): string} brought - The text of the file a system
 *  literal names, empty where none was read
 * @return {Map.<string, string>} - General entity names to their values
 */
const generalsIn = function(text, brought) {
  return new Map([...boundIn(text, brought)]
    .map(([name, {double, single}]) => [name, double ?? single])
    .filter(([, value]) => value !== undefined))
}

/**
 * The general entities the internal subset of a text binds to an external
 * parsed entity, its first declaration naming an external identifier and no
 * `NDATA`, as `boundIn` reads them. Content may reference one, read from a
 * file this run never opens, where an attribute value may not (#1578). No
 * file a parameter entity names is read: `external` accepts that text whole.
 * @param {string} text - Source text
 * @return {Set.<string>} - General entity names
 */
const externalsIn = function(text) {
  return new Set([...boundIn(text, () => '')]
    .filter(([, {external, unparsed}]) => external && !unparsed)
    .map(([name]) => name))
}

/**
 * A numeric character reference, the text between its `&` and `;` captured.
 * @type {RegExp}
 */
const NUMERIC = /&(#[0-9]+|#x[0-9A-Fa-f]+);/g

/**
 * No character forbidden anywhere.
 * @type {{at: number, what: string, why: string}}
 */
const CLEAN = {at: -1, what: '', why: ''}

/**
 * The literals a declaration resolves references in, each beside its offset:
 * the value of an entity declared inline, and every default of an attribute
 * list, its enumerations being unquoted.
 * @param {RegExpMatchArray} piece - A declaration matched by `MARKUP`
 * @param {number} from - Offset of the subset in the source
 * @return {Array.<{at: number, text: string}>} - The literals in order
 */
const literalsOf = function(piece, from) {
  const {kind, body} = piece.groups
  const at = from + piece.index + '<!'.length + (kind ?? '').length
  let held = []
  if (kind === 'ENTITY') {
    held = [...body.matchAll(VALUE)].map((value) => ({
      at: at + value[0].length - value.groups.value.length,
      text: value.groups.value,
    }))
  } else if (kind === 'ATTLIST') {
    held = [...body.matchAll(new RegExp(QUOTED, 'g'))]
      .map((literal) => ({at: at + literal.index, text: literal[0]}))
  }
  return held
}

/**
 * The first character a text holds as itself that its XML version forbids.
 * @param {string} text - The document's text, or a file it brings in
 * @param {object} charter - What the document's XML version keeps out
 * @return {{at: number, what: string, why: string}} - Where it stands and how
 *  a complaint names it, or `CLEAN`
 */
const typed = function(text, charter) {
  const held = text.search(charter.held)
  let found = CLEAN
  if (held >= 0) {
    found = {
      at: held, what: `character ${notated(text, held)}`,
      why: `is one XML ${charter.version} forbids`,
    }
  }
  return found
}

/**
 * The first reference to a character the charter keeps out that a literal
 * of a subset holds, where a declaration there or in the file a parameter
 * entity brings resolves it, or a character the whole of that file holds as
 * itself (#1547). One a file brings stands at that entity's `%`, the file not
 * being the source the complaint places it in.
 * @param {string} subset - The subset's run of pieces
 * @param {number} from - Offset of the subset in the source
 * @param {object} charter - What the document's XML version keeps out
 * @param {function(string): string} brought - The text of the file a system
 *  literal names, empty where none was read
 * @return {{at: number, what: string, why: string}} - Where it stands and how
 *  a complaint names it, or `CLEAN`
 */
const declared = function(subset, from, charter, brought) {
  const pieces = [...subset.matchAll(PIECES)]
  const systems = systemsOf(pieces)
  let found = CLEAN
  for (const piece of pieces) {
    const {parameter} = piece.groups
    const named = literalsOf(piece, from).flatMap((literal) =>
      [...literal.text.matchAll(NUMERIC)]
        .filter((reference) => outlawed(reference[1], charter))
        .map((reference) => ({at: literal.at + reference.index, reference})))
    if (found === CLEAN && named.length > 0) {
      found = {
        at: named[0].at, what: `reference "${named[0].reference[0]}"`,
        why: `names a character XML ${charter.version} forbids`,
      }
    }
    if (found === CLEAN && parameter) {
      const file = brought(systems.get(parameter) ?? '')
      let inside = typed(file, charter)
      if (inside === CLEAN) {
        inside = declared(
          EXTERNAL.exec(parted(file).text).groups.subset, 0, charter, () => '')
      }
      if (inside !== CLEAN) {
        found = {
          at: from + piece.index, what: `parameter entity "${parameter}"`,
          why: `brings in a ${inside.what} that ${inside.why}`,
        }
      }
    }
  }
  return found
}

/**
 * The complaint a forbidden sequence earns, saying where in the source it
 * stands.
 * @param {string} str - XML source
 * @param {number} at - Offset the sequence begins at
 * @param {string} what - How the message should name the sequence
 * @param {string} why - What is wrong with it standing there
 * @return {{reason: string, line: number, pos: number, namespace: boolean}} -
 *  The one-sentence complaint, and where it stands
 */
const complaint = function(str, at, what, why) {
  const {line, pos} = placeAt(str, at)
  return {
    reason: `the ${what} at ${line}:${pos} ${why}`,
    line: line, pos: pos, namespace: false,
  }
}

/**
 * U+FFFD REPLACEMENT CHARACTER, a character XML admits.
 * @type {string}
 */
const REPLACEMENT = '\uFFFD'

/**
 * The bytes UTF-8 writes the replacement character in.
 * @type {Buffer}
 */
const WRITTEN = Buffer.from(REPLACEMENT)

/**
 * The text of a file's bytes, read as UTF-8. A byte UTF-8 cannot read decodes
 * to the replacement character a written one also reads as, so the first such
 * byte reads instead as the lone surrogate U+DC80 to U+DCFF naming it, which
 * no XML document may hold, and the parse refuses the file there (#1547).
 * @param {Buffer} bytes - What the file holds
 * @return {string} - Its text
 */
const textOf = function(bytes) {
  const text = bytes.toString('utf8')
  let read = text
  let last = 0
  let byte = 0
  let at = text.indexOf(REPLACEMENT)
  while (at >= 0) {
    byte += Buffer.byteLength(text.slice(last, at))
    last = at
    at = text.indexOf(REPLACEMENT, at + 1)
    if (!bytes.subarray(byte, byte + WRITTEN.length).equals(WRITTEN)) {
      read = [
        text.slice(0, last),
        String.fromCharCode(0xDC00 + bytes[byte]),
        text.slice(last + 1),
      ].join('')
      at = -1
    }
  }
  return read
}

/**
 * The first character a text holds that its XML version forbids: one typed
 * as itself anywhere, else one a reference names in an entity value or an
 * attribute default of its internal subset, or of a file a parameter entity
 * there brings in (#1524, #1540). A reference in an entity value counts once,
 * where it is declared, used or not, as xsltproc and Saxon refuse it.
 * @param {string} text - Source text, its byte order mark held aside
 * @param {object} charter - What the text's XML version keeps out
 * @param {function(string): string} brought - The text of the file a system
 *  literal names, empty where none was read
 * @return {{at: number, what: string, why: string}} - Where it stands and how
 *  a complaint names it, `at` below zero where the text holds none
 */
const contraband = function(text, charter, brought) {
  const prolog = PROLOG.exec(text)
  const subset = prolog.groups.subset ?? ''
  let found = typed(text, charter)
  if (found === CLEAN) {
    found = declared(
      subset, prolog[0].length - subset.length, charter, brought)
  }
  return found
}

module.exports = {
  ENDINGS,
  NAMED,
  chartered,
  complaint,
  contraband,
  externalsIn,
  generalsIn,
  outlawed,
  parted,
  offsetAt,
  placeAt,
  character,
  genuine,
  parsedOf,
  spelling,
  stretch,
  skip,
  systemsIn,
  textOf,
}
