# Stray

A correct example holding text above its first module.

Incorrect:

```xsl
<xsl:if test="$a">
  <xsl:if test="$b">
    <xsl:value-of select="."/>
  </xsl:if>
</xsl:if>
```

Correct:

```xsl
<xsl:if test="$a">
  <xsl:if test="$b">
    <xsl:value-of select="."/>
  </xsl:if>
</xsl:if>
<!-- a.xsl -->
<xsl:if test="$a and $b">
  <xsl:value-of select="."/>
</xsl:if>
```
