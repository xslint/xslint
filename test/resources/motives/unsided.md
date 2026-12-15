# Unsided

An example above every side.

```xsl
<xsl:if test="$a and $b">
  <xsl:value-of select="."/>
</xsl:if>
```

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
<xsl:if test="$a and $b">
  <xsl:value-of select="."/>
</xsl:if>
```
