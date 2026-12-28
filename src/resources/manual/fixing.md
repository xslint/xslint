# Fixing

`--fix` applies the corrections that are deterministic and leave the stylesheet
meaning what it meant. `--fix-suggestions` applies those and the ones that
change behavior, remove code, or are one of several reasonable corrections,
which a plain `--fix` never touches. A correction needing real judgment — a
fresh name, a more specific path — stays report-only, and a run without either
flag reports how many defects each option would fix.

```bash
xslint --fix path/to/dir
xslint --fix-suggestions path/to/dir
```

Only the exact span that was flagged is rewritten — the rest of the file is
left byte-for-byte intact — and a fix is skipped rather than applied when the
source no longer matches what it expects. The file is written back in the
encoding it was read in, which its byte order mark or XML declaration names.
When that encoding cannot spell the fixed text, as with a two-byte character
in an EUC-JP file, or the `中` a fix writes for a `&#x4E2D;` in an ISO-8859-1
one, xslint leaves the file unfixed and warns, naming it. Where two
corrections cover the same
piece of an expression — the redundant whitespace in `d[position()  =  1]` sits
inside the predicate that becomes `d[1]` — the wider one is applied first. The
run then lints the rewritten text and fixes what is still there, pass after
pass, so `not(not(not(not(@a))))` comes out as `@a` in one run. It stops after
ten passes, and leaves alone a file whose next pass would undo an earlier one.
Either way it warns and names the file. The report lists what the last pass
left, at its position in the rewritten file.

A stylesheet the system refuses to write, such as one whose mode makes it read
only, earns a warning naming it and keeps the text it held. Its defects are
reported where they still stand, none of them counted among the fixed, and the
rest of the tree is written and reported as usual.

Which corrections a check offers, in which of those two tiers, and why the
construct is worth correcting at all, is on that check's own page in the
[check catalog](../index.html).

An expression xslint cannot parse draws one defect, from the validator, and the
checks that read expressions say nothing further about it: a stylesheet whose
real fault is a missing bracket comes back with that fault and not with a page
of advice about text no processor accepts. A rule that matches the attribute
structurally rather than reading the expression can still report there, and is
never offered a correction. Fix the syntax and the rest of the feedback appears
on the next run.

Where the expression sits no longer decides whether you are told why. A bare
one — a `select`, a `test`, and the rest listed under
`invalid-xpath-expression` — a **pattern** such as `match`, and each expression
the braces of an attribute value template, a text value template or a shadow
attribute enclose are all parsed, and whichever of them is broken is reported as
malformed. The report points at the character the parser stopped on rather than
at the attribute holding it, so a fault buried in a long expression, or in the
second of two `{...}` on one line, names its own column.

Pass `--fix-dry-run` to see what would remain after fixing, without writing any
file:

```bash
xslint --fix-dry-run path/to/dir
```
