# Commented

A correct example a one-word comment runs through.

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
<!-- more -->
<xsl:if test="$a and $b">
  <xsl:value-of select="."/>
</xsl:if>
```
