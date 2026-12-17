# Duplicate named template

Two named templates of one expanded name at one import precedence are static
error `XTSE0660`, and the processor refuses the whole stylesheet. Names compare
by namespace, not prefix, and a module included twice declares its templates
twice. Rename one template, remove it or the repeated `xsl:include`, or move it
to an importing module, where the higher precedence makes it win.

Incorrect:

```xsl
<xsl:stylesheet version="3.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
  <xsl:template match="/">
    <xsl:call-template name="row"/>
  </xsl:template>
  <xsl:template name="row">
    <tr/>
  </xsl:template>
  <xsl:template name="row">
    <td/>
  </xsl:template>
</xsl:stylesheet>
```

Correct:

```xsl
<xsl:stylesheet version="3.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
  <xsl:template match="/">
    <xsl:call-template name="row"/>
    <xsl:call-template name="cell"/>
  </xsl:template>
  <xsl:template name="row">
    <tr/>
  </xsl:template>
  <xsl:template name="cell">
    <td/>
  </xsl:template>
</xsl:stylesheet>
```

Only from XSLT 2.0 does a template of the name at a higher import precedence
excuse the pair. Left alone: a `use-when` that may drop either, modules no
entry holds, and trees reaching past the linted files.
