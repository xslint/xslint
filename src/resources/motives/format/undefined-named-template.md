# Undefined named template

From XSLT 2.0, an `xsl:call-template` naming a template no module of the
stylesheet declares is static error `XTSE0650`, and the processor refuses the
whole stylesheet. XSLT 1.0 names no error for it, and xsltproc stops the
transformation without output once the call runs. Names compare by namespace,
so `doc:column` is not `column`. Correct the name, or declare the template in
a module the stylesheet imports or includes.

Incorrect:

```xsl
<xsl:stylesheet version="3.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
  <xsl:template match="/">
    <xsl:call-template name="heading"/>
  </xsl:template>
  <xsl:template name="header">
    <h1>Report</h1>
  </xsl:template>
</xsl:stylesheet>
```

Correct:

```xsl
<xsl:stylesheet version="3.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
  <xsl:template match="/">
    <xsl:call-template name="header"/>
  </xsl:template>
  <xsl:template name="header">
    <h1>Report</h1>
  </xsl:template>
</xsl:stylesheet>
```

Left alone: modules no entry holds, trees reaching past the linted files, calls
a `use-when` may drop, and calls inside top-level data such as a documentation
block.
