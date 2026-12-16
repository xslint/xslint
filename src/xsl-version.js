/*
 * SPDX-FileCopyrightText: Copyright (c) 2025-2026 Max Trunnikov
 * SPDX-License-Identifier: MIT
 */

const {holding} = require('./tree')
const {attributeOf} = require('./expressions')
const {GAPS, NAMED, qualified} = require('./tokens')

/**
 * The XSLT namespace, which distinguishes a stylesheet root from a literal
 * result element standing in as one.
 * @type {string}
 */
const XSLT = 'http://www.w3.org/1999/XSL/Transform'

/**
 * The version the 2.0 language begins at. Gates read it as a floor rather than
 * a name, so every version after it is modern too: XSLT 3.0 §3.9 puts XSLT 1.0
 * behaviour at an effective version of exactly 1.0, and anything from here up
 * is outside it.
 * @type {string}
 */
const MODERN = '2.0'

/**
 * The versions this tool knows, in the spelling every gate compares against.
 * @type {Array.<string>}
 */
const KNOWN = ['1.0', '2.0', '3.0']

/**
 * How the `validation` attribute XSLT 2.0 put on instructions building nodes
 * writes its value, which every row naming it shares.
 * @type {string}
 */
const VALIDATION = '"strict" | "lax" | "preserve" | "strip"'

/**
 * How the `visibility` attribute XSLT 3.0 put on named components writes its
 * value, which every row naming it shares.
 * @type {string}
 */
const VISIBILITY = '"public" | "private" | "final" | "abstract"'

/**
 * How `xsl:accept` and `xsl:expose` of XSLT 3.0 write the kind of component
 * they are about.
 * @type {string}
 */
const COMPONENT = [
  '"template" | "function" | "attribute-set"', '"variable" | "mode" | "*"!',
].join(' | ')

/**
 * How XSLT 3.0 writes the output method a JSON serializer uses for a node.
 * @type {string}
 */
const SERIALIZED = '"xml" | "html" | "xhtml" | "text" | qname-but-not-ncname'

/**
 * What each XSLT version added to the elements it defines, by local name, each
 * beside the attributes it added and their values, written as `accepts` reads
 * them. The 1.0 row is XSLT 1.0's element syntax summary (Appendix B) whole,
 * each `tokens` named for what the prose allows there (§3.4, §7.1.1, §14.1);
 * the 2.0 and 3.0 rows name what those versions add (#1071, #1175).
 * @type {{[version: string]: {[element: string]: {[name: string]: string}}}}
 */
const ELEMENTS = {
  '1.0': {
    'apply-imports': {},
    'apply-templates': {'select': 'node-set-expression', 'mode': 'qname'},
    'attribute': {'name': '{ qname }!', 'namespace': '{ uri-reference }'},
    'attribute-set': {'name': 'qname!', 'use-attribute-sets': 'qnames'},
    'call-template': {'name': 'qname!'},
    'choose': {},
    'comment': {},
    'copy': {'use-attribute-sets': 'qnames'},
    'copy-of': {'select': 'expression!'},
    'decimal-format': {
      'name': 'qname',
      'decimal-separator': 'char',
      'grouping-separator': 'char',
      'infinity': 'string',
      'minus-sign': 'char',
      'NaN': 'string',
      'percent': 'char',
      'per-mille': 'char',
      'zero-digit': 'char',
      'digit': 'char',
      'pattern-separator': 'char',
    },
    'element': {
      'name': '{ qname }!',
      'namespace': '{ uri-reference }',
      'use-attribute-sets': 'qnames',
    },
    'fallback': {},
    'for-each': {'select': 'node-set-expression!'},
    'if': {'test': 'boolean-expression!'},
    'import': {'href': 'uri-reference!'},
    'include': {'href': 'uri-reference!'},
    'key': {'name': 'qname!', 'match': 'pattern!', 'use': 'expression!'},
    'message': {'terminate': '"yes" | "no"'},
    'namespace-alias': {
      'stylesheet-prefix': 'prefix | "#default"!',
      'result-prefix': 'prefix | "#default"!',
    },
    'number': {
      'level': '"single" | "multiple" | "any"',
      'count': 'pattern',
      'from': 'pattern',
      'value': 'number-expression',
      'format': '{ string }',
      'lang': '{ nmtoken }',
      'letter-value': '{ "alphabetic" | "traditional" }',
      'grouping-separator': '{ char }',
      'grouping-size': '{ number }',
    },
    'otherwise': {},
    'output': {
      'method': '"xml" | "html" | "text" | qname-but-not-ncname',
      'version': 'nmtoken',
      'encoding': 'string',
      'omit-xml-declaration': '"yes" | "no"',
      'standalone': '"yes" | "no"',
      'doctype-public': 'string',
      'doctype-system': 'string',
      'cdata-section-elements': 'qnames',
      'indent': '"yes" | "no"',
      'media-type': 'string',
    },
    'param': {'name': 'qname!', 'select': 'expression'},
    'preserve-space': {'elements': 'name-tests!'},
    'processing-instruction': {'name': '{ ncname }!'},
    'sort': {
      'select': 'string-expression',
      'lang': '{ nmtoken }',
      'data-type': '{ "text" | "number" | qname-but-not-ncname }',
      'order': '{ "ascending" | "descending" }',
      'case-order': '{ "upper-first" | "lower-first" }',
    },
    'strip-space': {'elements': 'name-tests!'},
    'stylesheet': {
      'id': 'id',
      'extension-element-prefixes': 'prefixes',
      'exclude-result-prefixes': 'prefixes',
      'version': 'number!',
    },
    'template': {
      'match': 'pattern',
      'name': 'qname',
      'priority': 'number',
      'mode': 'qname',
    },
    'text': {'disable-output-escaping': '"yes" | "no"'},
    'transform': {
      'id': 'id',
      'extension-element-prefixes': 'prefixes',
      'exclude-result-prefixes': 'prefixes',
      'version': 'number!',
    },
    'value-of': {
      'select': 'string-expression!',
      'disable-output-escaping': '"yes" | "no"',
    },
    'variable': {'name': 'qname!', 'select': 'expression'},
    'when': {'test': 'boolean-expression!'},
    'with-param': {'name': 'qname!', 'select': 'expression'},
  },
  '2.0': {
    'analyze-string': {
      'select': 'expression!',
      'regex': '{ string }!',
      'flags': '{ string }',
    },
    'attribute': {
      'select': 'expression',
      'separator': '{ string }',
      'type': 'qname',
      'validation': VALIDATION,
    },
    'character-map': {'name': 'qname!', 'use-character-maps': 'qnames'},
    'comment': {'select': 'expression'},
    'copy': {
      'copy-namespaces': '"yes" | "no"',
      'inherit-namespaces': '"yes" | "no"',
      'type': 'qname',
      'validation': VALIDATION,
    },
    'copy-of': {
      'copy-namespaces': '"yes" | "no"',
      'type': 'qname',
      'validation': VALIDATION,
    },
    'document': {'validation': VALIDATION, 'type': 'qname'},
    'element': {
      'inherit-namespaces': '"yes" | "no"',
      'type': 'qname',
      'validation': VALIDATION,
    },
    'for-each-group': {
      'select': 'expression!',
      'group-by': 'expression',
      'group-adjacent': 'expression',
      'group-starting-with': 'pattern',
      'group-ending-with': 'pattern',
      'collation': '{ uri-reference }',
    },
    'function': {
      'name': 'qname!',
      'as': 'sequence-type',
      'override': '"yes" | "no"',
    },
    'import-schema': {
      'namespace': 'uri-reference',
      'schema-location': 'uri-reference',
    },
    'key': {'collation': 'uri-reference'},
    'matching-substring': {},
    'message': {'select': 'expression'},
    'namespace': {'name': '{ ncname }!', 'select': 'expression'},
    'next-match': {},
    'non-matching-substring': {},
    'number': {'select': 'expression', 'ordinal': '{ string }'},
    'output': {
      'name': 'qname',
      'byte-order-mark': '"yes" | "no"',
      'escape-uri-attributes': '"yes" | "no"',
      'include-content-type': '"yes" | "no"',
      'normalization-form': 'nmtoken',
      'undeclare-prefixes': '"yes" | "no"',
      'use-character-maps': 'qnames',
    },
    'output-character': {'character': 'char!', 'string': 'string!'},
    'param': {
      'as': 'sequence-type',
      'required': '"yes" | "no"',
      'tunnel': '"yes" | "no"',
    },
    'perform-sort': {'select': 'expression'},
    'processing-instruction': {'select': 'expression'},
    'result-document': {
      'format': '{ qname }',
      'href': '{ uri-reference }',
      'validation': VALIDATION,
      'type': 'qname',
      'method': '{ "xml" | "html" | "xhtml" | "text" | qname-but-not-ncname }',
      'byte-order-mark': '{ "yes" | "no" }',
      'cdata-section-elements': '{ qnames }',
      'doctype-public': '{ string }',
      'doctype-system': '{ string }',
      'encoding': '{ string }',
      'escape-uri-attributes': '{ "yes" | "no" }',
      'include-content-type': '{ "yes" | "no" }',
      'indent': '{ "yes" | "no" }',
      'media-type': '{ string }',
      'normalization-form': '{ nmtoken }',
      'omit-xml-declaration': '{ "yes" | "no" }',
      'standalone': '{ "yes" | "no" | "omit" }',
      'undeclare-prefixes': '{ "yes" | "no" }',
      'use-character-maps': 'qnames',
      'output-version': '{ nmtoken }',
    },
    'sequence': {'select': 'expression'},
    'sort': {'collation': '{ uri-reference }', 'stable': '{ "yes" | "no" }'},
    'stylesheet': {
      'default-validation': '"preserve" | "strip"',
      'input-type-annotations': '"preserve" | "strip" | "unspecified"',
    },
    'template': {'as': 'sequence-type'},
    'transform': {
      'default-validation': '"preserve" | "strip"',
      'input-type-annotations': '"preserve" | "strip" | "unspecified"',
    },
    'value-of': {'separator': '{ string }'},
    'variable': {'as': 'sequence-type'},
    'with-param': {'as': 'sequence-type', 'tunnel': '"yes" | "no"'},
  },
  '3.0': {
    'accept': {
      'component': COMPONENT,
      'names': 'tokens!',
      'visibility': '"public" | "private" | "final" | "abstract" | "hidden"!',
    },
    'accumulator': {
      'name': 'qname!',
      'initial-value': 'expression!',
      'as': 'sequence-type',
      'streamable': 'boolean',
    },
    'accumulator-rule': {
      'match': 'pattern!',
      'phase': '"start" | "end"',
      'select': 'expression',
    },
    'assert': {
      'test': 'expression!',
      'select': 'expression',
      'error-code': '{ qname }',
    },
    'attribute-set': {'visibility': VISIBILITY, 'streamable': 'boolean'},
    'break': {'select': 'expression'},
    'catch': {'errors': 'tokens', 'select': 'expression'},
    'context-item': {
      'as': 'sequence-type',
      'use': '"required" | "optional" | "absent"',
    },
    'copy': {'select': 'expression'},
    'copy-of': {'copy-accumulators': 'boolean'},
    'decimal-format': {'exponent-separator': 'char'},
    'evaluate': {
      'xpath': 'expression!',
      'as': 'sequence-type',
      'base-uri': '{ uri-reference }',
      'with-params': 'expression',
      'context-item': 'expression',
      'namespace-context': 'expression',
      'schema-aware': '{ boolean }',
    },
    'expose': {
      'component': COMPONENT,
      'names': 'tokens!',
      'visibility': '"public" | "private" | "final" | "abstract"!',
    },
    'fork': {},
    'for-each-group': {'composite': 'boolean'},
    'function': {
      'visibility': VISIBILITY,
      'streamability': 'nmtoken',
      'override-extension-function': 'boolean',
      'new-each-time': 'boolean | "maybe"',
      'cache': 'boolean',
    },
    'global-context-item': {
      'as': 'sequence-type',
      'use': '"required" | "optional" | "absent"',
    },
    'iterate': {'select': 'expression!'},
    'key': {'composite': 'boolean'},
    'map': {},
    'map-entry': {'key': 'expression!', 'select': 'expression'},
    'merge': {},
    'merge-action': {},
    'merge-key': {
      'select': 'expression',
      'lang': '{ nmtoken }',
      'order': '{ "ascending" | "descending" }',
      'collation': '{ uri-reference }',
      'case-order': '{ "upper-first" | "lower-first" }',
      'data-type': '{ "text" | "number" | qname-but-not-ncname }',
    },
    'merge-source': {
      'name': 'ncname',
      'for-each-item': 'expression',
      'for-each-source': 'expression',
      'select': 'expression!',
      'streamable': 'boolean',
      'use-accumulators': 'tokens',
      'sort-before-merge': 'boolean',
      'validation': VALIDATION,
      'type': 'qname',
    },
    'message': {'error-code': '{ qname }'},
    'mode': {
      'name': 'qname',
      'streamable': 'boolean',
      'use-accumulators': 'tokens',
      'on-no-match': [
        '"deep-copy" | "shallow-copy" | "deep-skip" | "shallow-skip"',
        '"text-only-copy" | "fail"',
      ].join(' | '),
      'on-multiple-match': '"use-last" | "fail"',
      'warning-on-no-match': 'boolean',
      'warning-on-multiple-match': 'boolean',
      'typed': 'boolean | "strict" | "lax" | "unspecified"',
      'visibility': '"public" | "private" | "final"',
    },
    'next-iteration': {},
    'number': {'start-at': '{ string }'},
    'on-completion': {'select': 'expression'},
    'on-empty': {'select': 'expression'},
    'on-non-empty': {'select': 'expression'},
    'output': {
      'allow-duplicate-names': 'boolean',
      'build-tree': 'boolean',
      'html-version': 'number',
      'item-separator': 'string',
      'json-node-output-method': SERIALIZED,
      'parameter-document': 'uri-reference',
      'suppress-indentation': 'qnames',
    },
    'override': {},
    'package': {
      'id': 'id',
      'name': 'uri-reference',
      'package-version': 'string',
      'version': 'number!',
      'input-type-annotations': '"preserve" | "strip" | "unspecified"',
      'declared-modes': 'boolean',
    },
    'param': {'static': 'boolean'},
    'result-document': {
      'allow-duplicate-names': '{ boolean }',
      'build-tree': '{ boolean }',
      'html-version': '{ number }',
      'item-separator': '{ string }',
      'json-node-output-method': `{ ${SERIALIZED} }`,
      'parameter-document': '{ uri-reference }',
      'suppress-indentation': '{ qnames }',
    },
    'source-document': {
      'href': '{ uri-reference }!',
      'streamable': 'boolean',
      'use-accumulators': 'tokens',
      'validation': VALIDATION,
      'type': 'qname',
    },
    'template': {'visibility': VISIBILITY},
    'try': {'select': 'expression', 'rollback-output': 'boolean'},
    'use-package': {'name': 'uri-reference!', 'package-version': 'string'},
    'variable': {'static': 'boolean', 'visibility': VISIBILITY},
    'where-populated': {},
  },
}

/**
 * What each XSLT version added to the elements that may hold content, an
 * element or text past white space. The 1.0 row is every element XSLT 1.0's
 * syntax summary gives a content model (Appendix B), the rest being empty
 * there; a later version's row names those it opens (#1071).
 * @type {{[version: string]: Array.<string>}}
 */
const CONTENT = {
  '1.0': [
    'apply-templates', 'attribute', 'attribute-set', 'call-template', 'choose',
    'comment', 'copy', 'element', 'fallback', 'for-each', 'if', 'message',
    'otherwise', 'param', 'processing-instruction', 'stylesheet', 'template',
    'text', 'transform', 'variable', 'when', 'with-param',
  ],
}

/**
 * What each XSLT version added to the attributes a literal result element may
 * carry in the XSLT namespace, written as `accepts` reads them. The 1.0 row is
 * XSLT 1.0's: `xsl:version` (§2.3), `xsl:exclude-result-prefixes` (§7.1.1),
 * `xsl:use-attribute-sets` (§7.1.4), `xsl:extension-element-prefixes` (§14.1).
 * @type {{[version: string]: {[name: string]: string}}}
 */
const LITERALS = {
  '1.0': {
    'version': 'number',
    'exclude-result-prefixes': 'prefixes',
    'use-attribute-sets': 'qnames',
    'extension-element-prefixes': 'prefixes',
  },
  '2.0': {
    'xpath-default-namespace': 'uri-reference',
    'default-collation': 'tokens',
    'use-when': 'expression',
    'inherit-namespaces': '"yes" | "no"',
    'type': 'qname',
    'validation': VALIDATION,
  },
  '3.0': {
    'default-mode': 'qname | "#unnamed"',
    'default-validation': '"preserve" | "strip"',
    'expand-text': 'boolean',
  },
}

/**
 * What each XSLT version added to the standard attributes, those any XSLT
 * element may carry without a namespace, written as `accepts` reads them. XSLT
 * 1.0 has none, its root alone declaring a version and prefixes; 2.0 opens them
 * to every element (§3.5), and 3.0 adds three more (§3.4).
 * @type {{[version: string]: {[name: string]: string}}}
 */
const SHARED = {
  '2.0': {
    'version': 'number',
    'exclude-result-prefixes': 'prefixes',
    'extension-element-prefixes': 'prefixes',
    'xpath-default-namespace': 'uri-reference',
    'default-collation': 'tokens',
    'use-when': 'expression',
  },
  '3.0': {
    'default-mode': 'qname | "#unnamed"',
    'default-validation': '"preserve" | "strip"',
    'expand-text': 'boolean',
  },
}

/**
 * What each version added to the functions of the default namespace, each
 * beside its arguments as its prototype writes them, which `admits` reads: the
 * core library of XPath 1.0, 2.0 and 3.1 beside what XSLT 1.0, 2.0 and 3.0 add
 * to it. A row names a widened function again whole, so `round` with two
 * arguments is 3.0 (#1071, #1175); another namespace is an extension (§14.2).
 * @type {{[version: string]: {[name: string]: string}}}
 */
const FUNCTIONS = {
  '1.0': {
    'last': '',
    'position': '',
    'count': 'node-set',
    'id': 'object',
    'local-name': 'node-set?',
    'namespace-uri': 'node-set?',
    'name': 'node-set?',
    'string': 'object?',
    'concat': 'string, string, string*',
    'starts-with': 'string, string',
    'contains': 'string, string',
    'substring-before': 'string, string',
    'substring-after': 'string, string',
    'substring': 'string, number, number?',
    'string-length': 'string?',
    'normalize-space': 'string?',
    'translate': 'string, string, string',
    'boolean': 'object',
    'not': 'boolean',
    'true': '',
    'false': '',
    'lang': 'string',
    'number': 'object?',
    'sum': 'node-set',
    'floor': 'number',
    'ceiling': 'number',
    'round': 'number',
    'document': 'object, node-set?',
    'key': 'string, object',
    'format-number': 'number, string, string?',
    'current': '',
    'unparsed-entity-uri': 'string',
    'generate-id': 'node-set?',
    'system-property': 'string',
    'element-available': 'string',
    'function-available': 'string',
  },
  '2.0': {
    'node-name': 'node',
    'nilled': 'node',
    'data': 'sequence',
    'base-uri': 'node?',
    'document-uri': 'node',
    'error': 'qname?, description?, object?',
    'trace': 'sequence, label',
    'abs': 'number',
    'round-half-to-even': 'number, precision?',
    'codepoints-to-string': 'codepoints',
    'string-to-codepoints': 'string',
    'compare': 'string, string, collation?',
    'codepoint-equal': 'string, string',
    'string-join': 'strings, separator',
    'normalize-unicode': 'string, form?',
    'upper-case': 'string',
    'lower-case': 'string',
    'encode-for-uri': 'string',
    'iri-to-uri': 'string',
    'escape-html-uri': 'string',
    'contains': 'string, string, collation?',
    'starts-with': 'string, string, collation?',
    'ends-with': 'string, string, collation?',
    'substring-before': 'string, string, collation?',
    'substring-after': 'string, string, collation?',
    'matches': 'string, pattern, flags?',
    'replace': 'string, pattern, replacement, flags?',
    'tokenize': 'string, pattern, flags?',
    'resolve-uri': 'uri, base?',
    'years-from-duration': 'duration',
    'months-from-duration': 'duration',
    'days-from-duration': 'duration',
    'hours-from-duration': 'duration',
    'minutes-from-duration': 'duration',
    'seconds-from-duration': 'duration',
    'year-from-dateTime': 'date-time',
    'month-from-dateTime': 'date-time',
    'day-from-dateTime': 'date-time',
    'hours-from-dateTime': 'date-time',
    'minutes-from-dateTime': 'date-time',
    'seconds-from-dateTime': 'date-time',
    'timezone-from-dateTime': 'date-time',
    'year-from-date': 'date',
    'month-from-date': 'date',
    'day-from-date': 'date',
    'timezone-from-date': 'date',
    'hours-from-time': 'time',
    'minutes-from-time': 'time',
    'seconds-from-time': 'time',
    'timezone-from-time': 'time',
    'adjust-dateTime-to-timezone': 'date-time, timezone?',
    'adjust-date-to-timezone': 'date, timezone?',
    'adjust-time-to-timezone': 'time, timezone?',
    'dateTime': 'date, time',
    'resolve-QName': 'string, element',
    'QName': 'uri, string',
    'prefix-from-QName': 'qname',
    'local-name-from-QName': 'qname',
    'namespace-uri-from-QName': 'qname',
    'namespace-uri-for-prefix': 'string, element',
    'in-scope-prefixes': 'element',
    'lang': 'string, node?',
    'root': 'node?',
    'index-of': 'sequence, item, collation?',
    'empty': 'sequence',
    'exists': 'sequence',
    'distinct-values': 'sequence, collation?',
    'insert-before': 'sequence, position, sequence',
    'remove': 'sequence, position',
    'reverse': 'sequence',
    'subsequence': 'sequence, number, number?',
    'unordered': 'sequence',
    'zero-or-one': 'sequence',
    'one-or-more': 'sequence',
    'exactly-one': 'sequence',
    'deep-equal': 'sequence, sequence, collation?',
    'avg': 'sequence',
    'max': 'sequence, collation?',
    'min': 'sequence, collation?',
    'sum': 'sequence, zero?',
    'id': 'strings, node?',
    'idref': 'strings, node?',
    'doc': 'uri',
    'doc-available': 'uri',
    'collection': 'uri?',
    'current-dateTime': '',
    'current-date': '',
    'current-time': '',
    'implicit-timezone': '',
    'default-collation': '',
    'static-base-uri': '',
    'key': 'string, object, node?',
    'unparsed-entity-public-id': 'string',
    'function-available': 'string, arity?',
    'type-available': 'string',
    'current-group': '',
    'current-grouping-key': '',
    'regex-group': 'group',
    'unparsed-text': 'uri, encoding?',
    'unparsed-text-available': 'uri, encoding?',
    'format-date': 'date, picture, language?, calendar?, place?',
    'format-dateTime': 'date-time, picture, language?, calendar?, place?',
    'format-time': 'time, picture, language?, calendar?, place?',
  },
  '3.0': {
    'format-integer': 'integer, picture, language?',
    'environment-variable': 'name',
    'available-environment-variables': '',
    'uri-collection': 'uri?',
    'unparsed-text-lines': 'uri, encoding?',
    'parse-xml': 'string',
    'parse-xml-fragment': 'string',
    'serialize': 'sequence, parameters?',
    'function-lookup': 'qname, arity',
    'function-name': 'function',
    'function-arity': 'function',
    'for-each': 'sequence, function',
    'filter': 'sequence, function',
    'fold-left': 'sequence, zero, function',
    'fold-right': 'sequence, zero, function',
    'for-each-pair': 'sequence, sequence, function',
    'head': 'sequence',
    'tail': 'sequence',
    'has-children': 'node?',
    'innermost': 'nodes',
    'outermost': 'nodes',
    'path': 'node?',
    'analyze-string': 'string, pattern, flags?',
    'round': 'number, precision?',
    'string-join': 'strings, separator?',
    'data': 'sequence?',
    'document-uri': 'node?',
    'node-name': 'node?',
    'nilled': 'node?',
    'element-with-id': 'strings, node?',
    'sort': 'sequence, collation?, key?',
    'parse-json': 'string, options?',
    'json-doc': 'uri, options?',
    'json-to-xml': 'string, options?',
    'xml-to-json': 'node, options?',
    'random-number-generator': 'seed?',
    'apply': 'function, array',
    'collation-key': 'string, collation?',
    'contains-token': 'string, token, collation?',
    'default-language': '',
    'parse-ietf-date': 'string',
    'load-xquery-module': 'uri, options?',
    'transform': 'options',
    'tokenize': 'string, pattern?, flags?',
    'trace': 'sequence, label?',
    'accumulator-before': 'name',
    'accumulator-after': 'name',
    'available-system-properties': '',
    'copy-of': 'sequence?',
    'snapshot': 'sequence?',
    'current-merge-group': 'source?',
    'current-merge-key': '',
    'current-output-uri': '',
    'stream-available': 'uri',
  },
}

/**
 * The names a whitespace-separated list holds.
 * @param {string} value - An attribute value holding a list
 * @return {Array.<string>} - Its items, in order
 */
const listed = function(value) {
  return value.split(GAPS).filter((one) => one !== '')
}

/**
 * Whether a value is an NCName: a name XML can spell, with no colon in it.
 * @param {string} value - An attribute value
 * @return {boolean} - True when it is one
 */
const unprefixed = function(value) {
  return qualified(value) && !value.includes(':')
}

/**
 * A value space that takes any text: an expression or a pattern is the
 * grammar's to read, and a string or a URI reference takes whatever 1.0 lets
 * an attribute hold.
 * @return {boolean} - True, whatever the value
 */
const free = function() {
  return true
}

/**
 * The value spaces the syntax summaries name, each a test of an attribute
 * value as written, untrimmed, as xsltproc reads one. A `number` is XPath's
 * with an optional minus (§5.5), a list of `prefixes` may hold `#default`
 * (§7.1.1), `name-tests` are those of XPath 1.0 (§3.4), and a 3.0 `boolean`
 * is trimmed before it is read (XSLT 3.0 §3.8.2).
 * @type {{[space: string]: function(string): boolean}}
 */
const VALUES = {
  'boolean': (value) => ['yes', 'no', 'true', 'false', '1', '0']
    .includes(value.trim()),
  'boolean-expression': free,
  'char': (value) => [...value].length === 1,
  'expression': free,
  'id': unprefixed,
  'name-tests': (value) => listed(value).every(
    (one) => one === '*' || qualified(one) ||
      one.endsWith(':*') && unprefixed(one.slice(0, -2)),
  ),
  'ncname': unprefixed,
  'nmtoken': (value) => value !== '' &&
    [...value].every((one) => NAMED.test(one)),
  'node-set-expression': free,
  'number': (value) => /^-?([0-9]+([.][0-9]*)?|[.][0-9]+)$/.test(value),
  'number-expression': free,
  'pattern': free,
  'prefix': unprefixed,
  'prefixes': (value) => listed(value).every(
    (one) => one === '#default' || unprefixed(one),
  ),
  'qname': qualified,
  'qname-but-not-ncname': (value) => qualified(value) && value.includes(':'),
  'qnames': (value) => listed(value).every(qualified),
  'sequence-type': free,
  'string': free,
  'string-expression': free,
  'tokens': (value) => listed(value).length > 0,
  'uri-reference': free,
}

/**
 * The lexical space of `xs:decimal`, which is the type `version` is declared
 * with. It is narrower than what `Number` will swallow — `0x2` and `2e0` are
 * numbers to JavaScript and versions to nobody — so the spelling is tested
 * before the value is.
 * @type {RegExp}
 */
const DECIMAL = /^[+-]?([0-9]+([.][0-9]*)?|[.][0-9]+)$/

/**
 * The one element XSLT 3.0 §3.9 excludes when it names the effective version:
 * `xsl:output`, whose `version` is a serialization parameter naming the
 * version of the output method, so `4.0` there asks for HTML 4.0. Nothing else
 * needs it, `xsl:result-document` spelling its own parameter `output-version`.
 * @type {string}
 */
const SERIALIZING = 'output'

/**
 * The version a declared value names. `version` is an `xs:decimal`, so `2`,
 * `2.0` and `2.00` are one number written three ways, and a processor drops
 * the surrounding whitespace; all are answered with the canonical spelling. A
 * value naming no version this tool knows is handed back untouched, so a gate
 * refuses it and a check can report it.
 * @param {string} value - The attribute's value
 * @return {string} - The canonical spelling, or the value as it stands
 */
const canonical = function(value) {
  const declared = value.trim()
  const known = DECIMAL.test(declared) &&
    KNOWN.find((one) => Number(one) === Number(declared))
  return known || declared
}

/**
 * Whether the version in force is the given one or later. A version gate is a
 * lower bound, not a list of spellings: a construct XSLT 2.0 introduced is in
 * 3.0 and in whatever comes after, and a hazard that begins where XSLT 1.0
 * behaviour ends only deepens past that point. A value that is no decimal names
 * no version and so clears no bound.
 * @param {string} version - The version in force, as `versionOf` answers it
 * @param {string} floor - The earliest version the construct belongs to
 * @return {boolean} - True when the version is the floor or later
 */
const since = function(version, floor) {
  return DECIMAL.test(version) && Number(version) >= Number(floor)
}

/**
 * The rows of a table above up to the given version, `ELEMENTS` or another,
 * each what one version added: together they are all XSLT defines by then.
 * @param {object} table - A table keyed by the version that added each row
 * @param {string} version - The version in force
 * @return {Array} - The row of that version and of every earlier one
 */
const rowsOf = function(table, version) {
  return Object.keys(table).filter((from) => since(version, from))
    .map((from) => table[from])
}

/**
 * The version that introduced an XSLT element, as a number: the first row of
 * `ELEMENTS` naming it. An element no version defines, or one outside the XSLT
 * namespace, answers `NaN`, which clears no floor and so leaves a gate's report
 * unmade (#1071).
 * @param {Node} node - Any element of a stylesheet
 * @return {number} - The version its name arrived in, or `NaN`
 */
const originOf = function(node) {
  return Number(Object.keys(ELEMENTS).find(
    (version) => node.namespaceURI === XSLT &&
      Object.hasOwn(ELEMENTS[version], node.localName),
  ))
}

/**
 * Whether a value fits the notation a row writes it in, which is that of XSLT
 * 1.0's syntax summary: alternatives split by `|`, each a literal in double
 * quotes or a space of `VALUES`, braces around an attribute value template and
 * a closing `!` where the summary sets a required attribute in bold. A value
 * template holding an expression is the grammar's to read.
 * @param {string} notation - How a row writes the attribute's value
 * @param {string} value - The value as the attribute holds it
 * @return {boolean} - True when the notation takes the value
 */
const accepts = function(notation, value) {
  const written = notation.replace(/!$/, '')
  return written.startsWith('{') && value.includes('{') ||
    written.replace(/^\{|\}$/g, '').split('|').map((one) => one.trim()).some(
      (one) => one === `"${value}"` || !one.startsWith('"') && VALUES[one](value),
    )
}

/**
 * Whether a notation marks its attribute required, as XSLT 1.0's syntax
 * summary does by setting the attribute in bold.
 * @param {string} notation - How a row writes the attribute's value
 * @return {boolean} - True when an element must carry the attribute
 */
const required = function(notation) {
  return notation.endsWith('!')
}

/**
 * Whether a call passing that many arguments fits a signature, written as an
 * XPath 1.0 prototype lists its arguments (§4): split by commas, `?` after an
 * optional one and `*` after one that repeats.
 * @param {string} signature - The arguments a row gives the function
 * @param {number} count - How many arguments the call passes
 * @return {boolean} - True when the function takes that many
 */
const admits = function(signature, count) {
  const parameters = signature.split(',').map((one) => one.trim())
    .filter((one) => one !== '')
  return count >= parameters.filter((one) => !/[?*]$/.test(one)).length && (
    count <= parameters.length || parameters.some((one) => one.endsWith('*'))
  )
}

/**
 * The XSLT version the given element declares, or empty when it declares none.
 * An XSLT element spells it `version`, or `_version` as any attribute of one
 * may be spelled; anything else — a literal result element standing in as the
 * stylesheet — spells it `xsl:version`, which has no shadow form, that being
 * what makes such an element a stylesheet. A serializing element's is output's.
 * @param {Node} element - The element to read
 * @return {string} - The declared version, or empty
 */
const declaring = function(element) {
  const xslt = element.namespaceURI === XSLT
  let declared = element.getAttributeNS(XSLT, 'version')
  if (xslt && element.localName === SERIALIZING) {
    declared = ''
  } else if (xslt) {
    declared = attributeOf(element, 'version')
  }
  return declared
}

/**
 * The version in force at the given node, which XSLT 3.0 §3.9 names the
 * effective version: the decimal value of the `version` attribute on the
 * element itself or on the innermost ancestor carrying one, excluding an
 * `xsl:output`'s. Either spelling governs everything below it, so the root
 * answers only when nothing nearer does.
 * @param {Node} node - Any node of a stylesheet, or the document itself
 * @return {string} - The version in force, or empty when none is declared
 */
const versionOf = function(node) {
  let element = holding(node)
  let found = ''
  while (found === '' && element !== null && element.nodeType === 1) {
    found = declaring(element) || ''
    element = element.parentNode
  }
  return canonical(found)
}

/**
 * The version in force at a node as a number, or `NaN` where none is declared
 * or what is declared is no decimal. A declarative gate compares it as a floor
 * and `NaN` clears no comparison, so an absent or malformed version leaves a
 * report unmade rather than inventing one against a stylesheet whose processor
 * would otherwise have to be guessed at (#851).
 * @param {Node} node - Any node of a stylesheet, or the document itself
 * @return {number} - The version in force, or `NaN`
 */
const numbered = function(node) {
  const version = versionOf(node)
  let found = NaN
  if (DECIMAL.test(version)) {
    found = Number(version)
  }
  return found
}

module.exports = {
  XSLT,
  MODERN,
  KNOWN,
  ELEMENTS,
  CONTENT,
  LITERALS,
  SHARED,
  FUNCTIONS,
  DECIMAL,
  rowsOf,
  accepts,
  required,
  admits,
  originOf,
  since,
  versionOf,
  numbered,
}
