# Missing template parameter

An `xsl:param` saying `required="yes"` must be passed by every
`xsl:call-template` of its template. A call omitting it is static error
`XTSE0690`, and the processor refuses the whole stylesheet. A tunnel
`xsl:with-param` does not count, since it fills a tunnel parameter only. Pass
the parameter, or drop `required="yes"` and give it a default.

Incorrect:

```xsl
<xsl:stylesheet version="3.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
  <xsl:template match="/">
    <xsl:call-template name="heading"/>
  </xsl:template>
  <xsl:template name="heading">
    <xsl:param name="level" required="yes"/>
    <h1 class="level-{$level}">Report</h1>
  </xsl:template>
</xsl:stylesheet>
```

Correct:

```xsl
<xsl:stylesheet version="3.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
  <xsl:template match="/">
    <xsl:call-template name="heading">
      <xsl:with-param name="level" select="1"/>
    </xsl:call-template>
  </xsl:template>
  <xsl:template name="heading">
    <xsl:param name="level" required="yes"/>
    <h1 class="level-{$level}">Report</h1>
  </xsl:template>
</xsl:stylesheet>
```

Left alone: XSLT 1.0, which ignores `required`, a tunnel parameter, calls to
a template no module declares, modules no entry holds, trees reaching past the
linted files, a `use-when` that may drop either side, and top-level data.
