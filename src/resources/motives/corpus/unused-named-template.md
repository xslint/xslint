# Unused named template

A named template that nothing runs is dead code: it costs the reader time and
drifts out of date unnoticed. Remove it, or call it.

Lint the whole project at once so the check sees every caller. A template that
only calls itself, or a loop of templates calling only each other, is reported
too. The processor enters `xsl:initial-template` directly, so any template
whose name ends in `:initial-template` is left alone, one of your own in
another namespace included. So is one its package publishes through
`visibility` or `xsl:expose`, or an `xsl:override` declares, since outside code
calls it.

Incorrect:

```xsl
<xsl:template name="footer">
  <footer>Copyright 2026</footer>
</xsl:template>
<!-- xsl:call-template name="footer" never appears in this stylesheet -->
```

Correct:

```xsl
<xsl:template name="footer">
  <footer>Copyright 2026</footer>
</xsl:template>

<xsl:template match="/">
  <xsl:call-template name="footer"/>
</xsl:template>
```
