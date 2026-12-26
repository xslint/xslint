/*
 * SPDX-FileCopyrightText: Copyright (c) 2025-2026 Max Trunnikov
 * SPDX-License-Identifier: MIT
 */

const fs = require('fs')
const {character, offsetAt, parted} = require('./source')
const {logger} = require('./logger')
const {encoded} = require('./encoding')

/**
 * The raw offset just past the source that decodes to `value` starting at
 * `from`, or `-1` when the source there does not decode to it (an already-
 * edited file). A line ending or tab answers to a space as well as to itself,
 * XML normalising each inside an attribute value, without which no fix could
 * reach an expression a wrap or tab crossed (#629, #1328).
 * @param {string} content - Raw source text
 * @param {number} from - Zero-based offset to match from
 * @param {string} value - The decoded fix value
 * @return {number} - The raw offset after the match, or -1
 */
const decodes = function(content, from, value) {
  let raw = from
  const matched = [...value].every((char) => {
    let step = [null, raw]
    if (raw < content.length) {
      step = character(content, raw)
    }
    const [decoded, next] = step
    raw = next
    return decoded === char || (char === ' ' && ['\n', '\t'].includes(decoded))
  })
  let past = -1
  if (matched) {
    past = raw
  }
  return past
}

/**
 * The edits that overlap none already accepted, in source order. Two fixes
 * whose spans intersect cannot both be applied: the second would splice text
 * with offsets the first has shifted. The left-most span wins, and where two
 * start together the wider one does. A dropped edit is logged at debug level,
 * as `settled` gives it the next pass.
 * @param {Array.<{defect: object, start: number, end: number}>} edits - Edits,
 *  each already verified against the file as it was read
 * @return {Array.<{defect: object, start: number, end: number}>} - The ones
 *  that do not overlap
 */
const disjoint = function(edits) {
  const kept = []
  let border = 0
  for (const edit of [...edits].sort(
    (left, right) => left.start - right.start || right.end - left.end,
  )) {
    if (edit.start < border) {
      logger.debug(
        [
          `Skipped fixing ${edit.defect.name} at`,
          `${edit.defect.file}:${edit.defect.fix.line}, it overlaps another fix`,
        ].join(' '),
      )
    } else {
      kept.push(edit)
      border = edit.end
    }
  }
  return kept
}

/**
 * Apply the fixes carried by defects to their sources, returning the rewritten
 * content of each changed file and the defects whose fix was applied. Each fix
 * names a position already worked out against the raw text, so the fixer goes
 * straight there and matches `value` decoding as it goes. A fix whose source
 * no longer decodes, or that overlaps an accepted one, is skipped.
 * @param {Array.<{file: string, content: string}>} sources - The original
 *  sources as they were read, a byte order mark `parted` off and written back
 * @param {Array.<{file: string, fix: {line: number, col: number, value: string,
 *  replacement: string, suggestion: boolean}}>} defects - Defects; only those
 *  carrying a `fix` are fixed (`offset` defaults to 0)
 * @param {boolean} suggestions - Whether to also apply the fixes marked as
 *  suggestions, not just the safe ones
 * @return {{contents: Map.<string, string>, applied: Array.<object>}} - The
 *  rewritten content by file and the defects that were applied
 */
const fixed = function(sources, defects, suggestions = false) {
  const fixable = defects.filter(
    (defect) => defect.fix && (suggestions || !defect.fix.suggestion),
  )
  const contents = new Map()
  const applied = []
  for (const source of sources) {
    const {file} = source
    const {mark, text: content} = parted(source.content)
    const edits = disjoint(
      fixable
        .filter((defect) => defect.file === file)
        .map((defect) => {
          const start = offsetAt(content, defect.fix.line, defect.fix.col)
          return {
            defect: defect,
            start: start,
            end: decodes(content, start, defect.fix.value),
          }
        })
        .filter(({defect, end}) => {
          if (end < 0) {
            logger.warn(
              [
                `Skipped fixing ${defect.name} at ${file}:${defect.fix.line},`,
                `the source no longer matches`,
              ].join(' '),
            )
          }
          return end >= 0
        }),
    )
    if (edits.length > 0) {
      let text = content
      for (const {defect, start, end} of [...edits].reverse()) {
        text =
          text.slice(0, start) +
          defect.fix.replacement +
          text.slice(end)
        applied.push(defect)
      }
      contents.set(file, mark + text)
    }
  }
  return {contents: contents, applied: applied}
}

/**
 * The most passes `settled` makes, a stop for fixes that keep rewriting one
 * another without ever bringing a file back to the same text.
 * @type {number}
 */
const PASSES = 10

/**
 * Fix, lint what the fixes rewrote, and fix again, so a fix `disjoint` held
 * back for overlapping a wider one gets its turn once the wider one lands. It
 * stops at a pass that applies nothing or after `PASSES` passes, and leaves
 * alone a file a pass would bring back to text it held, two fixes undoing each
 * other there. The linting after the first is `muted`, its warnings said once.
 * @param {Array.<{file: string, content: string}>} sources - The sources read
 * @param {Array.<object>} defects - What linting those sources found
 * @param {function(Array.<{file: string, content: string}>): Array.<object>}
 *  linted - What linting a set of rewritten sources finds
 * @param {boolean} suggestions - Whether to also apply the suggestions
 * @param {function(string, string): boolean} writable - Whether a file can
 *  take a text, which its encoding may have no byte for
 * @return {{contents: Map.<string, string>, applied: Array.<object>,
 *  remaining: Array.<object>}} - The rewritten content by file, the defects
 *  every pass applied, and what linting the last content found
 */
const settled = function(
  sources, defects, linted, suggestions, writable = () => true,
) {
  const held = new Map(
    sources.map((source) => [source.file, new Set([source.content])]),
  )
  const contents = new Map()
  const stopped = new Set()
  const current = () => sources.map((source) => ({
    file: source.file,
    content: contents.get(source.file) ?? source.content,
  }))
  let applied = []
  let remaining = defects
  let passes = 0
  let fresh
  do {
    const pass = fixed(
      current(),
      remaining.filter((defect) => !stopped.has(defect.file)),
      suggestions,
    )
    const ours = (file) => pass.applied.filter((defect) => defect.file === file)
    for (const [file, content] of pass.contents) {
      if (held.get(file).has(content)) {
        stopped.add(file)
        logger.warn(
          [
            `Stopped fixing ${file}, as`,
            [...new Set(ours(file).map((defect) => defect.name))].join(', '),
            'would bring back text it held before',
          ].join(' '),
        )
      } else if (!writable(file, content)) {
        stopped.add(file)
        logger.warn(
          `Left ${file} unfixed, as its encoding cannot spell the text a fix leaves`,
        )
      }
    }
    fresh = [...pass.contents.keys()].filter((file) => !stopped.has(file))
    if (fresh.length > 0 && passes === PASSES) {
      logger.warn(
        `Stopped fixing ${fresh.join(', ')} after ${PASSES} passes with fixes left`,
      )
      fresh = []
    }
    fresh.forEach((file) => {
      held.get(file).add(pass.contents.get(file))
      contents.set(file, pass.contents.get(file))
    })
    applied = applied.concat(fresh.flatMap(ours))
    if (fresh.length > 0) {
      remaining = logger.muted(() => linted(current()))
      passes++
    }
  } while (fresh.length > 0)
  return {contents: contents, applied: applied, remaining: remaining}
}

/**
 * The rewritten stylesheets that reached the disk. A write that throws, as on
 * a file whose mode keeps it read only, costs a warning and that file alone,
 * which keeps the text it held.
 * @param {Map.<string, string>} contents - The rewritten content by file
 * @return {Map.<string, string>} - The same, less every file left unwritten
 */
const written = function(contents) {
  return new Map(
    [...contents].filter(([file, content]) => {
      let wrote = true
      try {
        fs.writeFileSync(file, encoded(file, content))
      } catch (error) {
        logger.warn(`File ${file} was not written, the system refusing it with ${error.code}`)
        wrote = false
      }
      return wrote
    }),
  )
}

module.exports = {
  fixed,
  settled,
  written,
}
