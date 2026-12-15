# Output

Defects are written to stdout; progress and diagnostic logs go to stderr, so
`xslint path/to/dir > report.txt` captures only the findings. Pass `--quiet` to
drop the informational log lines:

```bash
xslint --quiet
```

Output is colored only when it goes to an interactive terminal, so a redirected
or piped run stays plain text; setting the conventional `NO_COLOR` environment
variable turns coloring off everywhere.

## Machine-readable output

`--format` selects the output. `text` (the default) prints one line per
defect, naming its severity, file, line, column, message and check; `json`,
`sarif`, `gitlab` and `checkstyle` print a single document to stdout — logs
stay on stderr, so the document is clean to pipe or redirect; `github` prints
GitHub Actions workflow commands:

```bash
xslint --format json path/to/dir        # a flat array of defects
xslint --format sarif path/to/dir       # a SARIF 2.1.0 log
xslint --format github path/to/dir      # ::warning/::error annotations for CI
xslint --format gitlab path/to/dir      # a GitLab Code Quality report
xslint --format checkstyle path/to/dir  # a Checkstyle XML report
```

Each entry of the `json` array names the check as `rule` and carries its
`severity`, its `message`, and the `file`, `line` and `column` the defect stands
at. A fixable one carries a `fix` beside them, holding that span's own `line`
and `column`, the `value` it replaces, the `replacement` it would write, and
whether it is a `suggestion`. Defects come out ordered by file, then line, then
column, then rule — so two runs over one tree emit the same document, and a
report committed today diffs against one taken tomorrow.

Inside a GitHub Action, `--format github` makes each defect an inline
annotation on the pull-request diff with no upload step — the lowest-friction
way to see findings on a review.

SARIF feeds GitHub code scanning, so xslint findings appear as annotations on
pull requests. Each rule in the log is a check that drew a result, described by
the check's own message and graded at the severity the run gives it:

```yaml
- run: xslint --format sarif . > xslint.sarif || true
- uses: github/codeql-action/upload-sarif@v3
  with:
    sarif_file: xslint.sarif
```

The `|| true` keeps a findings exit code from failing the step before the
upload; the alerts still surface in code scanning.

GitLab reads the `gitlab` report as a Code Quality artifact and marks each
defect on the merge request diff. It keeps the report of a failed job too, so
the job can still fail on an `error`:

```yaml
xslint:
  script:
    - xslint --format gitlab . > gl-code-quality.json
  artifacts:
    reports:
      codequality: gl-code-quality.json
```

A `warning` is graded `minor` there and an `error` `major`. A defect's
`fingerprint` hashes its check, its file and its message and leaves its line
out, so GitLab does not call a defect new when an edit above it moves it down.

Jenkins reads the `checkstyle` report through the Warnings NG plugin. Each
defect is an `error` element under its `file`, the check named in `source` as
`xslint.<check>`:

```groovy
sh 'xslint --format checkstyle . > xslint.xml || true'
recordIssues tools: [checkStyle(pattern: 'xslint.xml')]
```

In a Maven project, the `checkstyle:check` goal reads the same report when
`skipExec` tells it not to run Checkstyle itself, and fails the build on an
`error`:

```bash
mvn checkstyle:check -Dcheckstyle.skipExec=true -Dcheckstyle.output.file=xslint.xml
```

Every machine-readable format names a file by its path from the working
directory, so run xslint from the repository root and the paths stay
repo-relative, which GitHub and GitLab both expect. A file outside the working
directory is named by its absolute path instead.
