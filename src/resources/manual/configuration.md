# Configuration

Project-wide settings live in a `.xslint.yml` file, discovered by walking up
from the current directory (or passed with `--config <path>`). Command-line
flags override the file, and the file overrides the built-in defaults.

```yaml
# .xslint.yml
preset: all              # default for --preset: recommended or all
rules:
  short-names: off       # turn one check off
  "unused-*": error      # or a family, by glob
  unabbreviated-axis: [warning, {prefer: {parent: verbose}}]  # or give options
exclude:
  - "test/**"                           # globs to skip, relative to this file
only:
  - "unused"                            # default for --only
max-warnings: 10                        # default for --max-warnings
log-level: info                         # default for --log-level
quiet: false                            # default for --quiet
baseline: xslint-baseline.json          # default for --baseline
entry:
  - "src/main.xsl"                      # stylesheets a build runs, default for --entry
public:
  - "logoPicture"                       # names called from outside the corpus
  - "tei:*"
```

- **`preset`** names the preset a run starts from, `recommended` unless it
  says `all`. Passing `--preset` replaces it.
- **`rules`** maps a check name — or a glob such as `unused-*` — to
  `off`, `warning`, or `error`. `off` disables the check (like `--suppress`);
  `warning` and `error` re-grade its severity. A check named exactly also runs
  where the preset leaves it out, which is how one style check joins a
  `recommended` run; a glob re-grades only the checks already in the run, so
  `"*": warning` or `"unused-*": error` adds none. A check named exactly may
  also take options, written as ESLint writes them:
  `[severity, {option: value}]`. A check that takes options lists them on its
  own page.
- **`exclude`** lists globs, relative to the config file's own directory, whose
  matching files are not linted. A pattern covering everything under a
  directory — `dir/**` — also stops the walk descending it, so an exclusion
  costs nothing rather than the walk it then throws away. A wildcard here reads
  a name opening with a dot like any other, so `dir/**` covers a
  `dir/.hidden/sheet.xsl` as much as the rest of what stands under `dir`.
- **`only`** lists the substrings `--only` would take, narrowing every run to
  the checks they name. Passing `--only` replaces this list rather than adding
  to it, and a check `rules` turns `off` stays off whichever of the two chose it.
  An entry no check name holds stops the run, naming that entry.
- **`max-warnings`**, **`log-level`**, and **`quiet`** set the defaults for the
  matching command-line flags.
- **`entry`** lists globs, relative to this file, of the stylesheets a build
  runs. Once given, `unreachable-module` reports each module no entry point
  reaches through `xsl:import` or `xsl:include`, and the `undefined-variable`
  and `broken-href` errors inside it fold into that report. Without it every
  stylesheet is an entry point. Passing `--entry` replaces it.
- **`public`** lists globs over the names of templates, functions and global
  variables a downstream project calls or overrides. The checks that report
  dead code count each name a glob matches as used, along with what it calls.
  A glob reads a name as the declaring stylesheet spells it, prefix included,
  since this file binds no prefix to a namespace: `tei:*` matches
  `tei:hook`, and misses `t:hook` even where `t` is bound to the TEI namespace.
  A component its package makes public, final or abstract through `visibility`
  or `xsl:expose` needs no glob, since those checks read both, and neither does
  one an `xsl:override` declares, which the used package calls.
- **`baseline`** names the [baseline](baseline.html) file a run compares
  against, relative to this file. Passing `--baseline` replaces it.

Unknown top-level keys, rule names that match no check, options a check does
not take or given to a glob, and values of the wrong type (a non-numeric
`max-warnings`, a non-list `exclude`, `only`, `entry` or `public`, a non-boolean
`quiet`, a non-string `log-level`, `preset`, or `baseline`) are reported and ignored, so
typos do not pass silently. A preset that does not exist, or an
`only` entry no check name holds, fails the run instead, before a file is read,
since a run over the wrong checks would read as a clean report. An
`exclude` glob is named the same way when a run walks a directory and the glob
excludes nothing anywhere under it, and so is an `entry` glob, or one
`--entry` gives, that matches none of the stylesheets such a run reads, and a
`public` glob that matches no template, function or global variable in them.
