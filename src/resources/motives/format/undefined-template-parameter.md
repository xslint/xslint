# Undefined template parameter

From XSLT 2.0, an `xsl:call-template` passing an `xsl:with-param` that no
`xsl:param` of the called template declares is static error `XTSE0680`, and
the processor refuses the whole stylesheet. In XSLT 3.0 a tunnel `xsl:param`
of that name does not count. Names compare by namespace, so `doc:level` is
not `level`. Correct the name, or declare the parameter.

Incorrect:

```xsl
<xsl:stylesheet version="3.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
  <xsl:template match="/">
    <xsl:call-template name="heading">
      <xsl:with-param name="depth" select="2"/>
    </xsl:call-template>
  </xsl:template>
  <xsl:template name="heading">
    <xsl:param name="level" select="1"/>
    <h1 class="level-{$level}">Report</h1>
  </xsl:template>
</xsl:stylesheet>
```

Correct:

```xsl
<xsl:stylesheet version="3.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
  <xsl:template match="/">
    <xsl:call-template name="heading">
      <xsl:with-param name="level" select="2"/>
    </xsl:call-template>
  </xsl:template>
  <xsl:template name="heading">
    <xsl:param name="level" select="1"/>
    <h1 class="level-{$level}">Report</h1>
  </xsl:template>
</xsl:stylesheet>
```

Left alone: XSLT 1.0, which ignores the parameter, a tunnel `xsl:with-param`,
calls to a template no module of its stylesheet declares, modules no entry
holds, trees reaching past the linted files, a `use-when` that may drop either
side, and top-level data.
