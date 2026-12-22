# Missing template parameter

From XSLT 2.0, an `xsl:call-template` omitting an `xsl:param` that the called
template marks `required="yes"` is static error `XTSE0690`, and the processor
refuses the whole stylesheet. A tunnel `xsl:param` is exempt, since an outer
call may supply it. Pass the parameter in an `xsl:with-param`, or drop
`required="yes"` and give it a default.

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

Left alone: XSLT 1.0, which ignores `required`, calls to a template no module
declares, modules no entry holds, trees reaching past the linted files, a
`use-when` that may drop either side, and top-level data.
