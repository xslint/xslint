# Param after content

A processor rejects an `xsl:param` that follows other content of its
`xsl:template` or `xsl:function`, though the file is well-formed XML and
nothing short of compiling it shows the fault. A parameter is declared before
any variable, instruction or literal result: only an `xsl:context-item` and
other `xsl:param` elements may stand ahead of it.

Incorrect:

```xsl
<xsl:template name="t">
  <xsl:variable name="v" select="1"/>
  <xsl:param name="p"/>
</xsl:template>
```

Correct:

```xsl
<xsl:template name="t">
  <xsl:param name="p"/>
  <xsl:variable name="v" select="1"/>
</xsl:template>
```
