# When or otherwise outside choose

A processor rejects an `xsl:when` or `xsl:otherwise` standing anywhere but
inside an `xsl:choose`, though the file is well-formed XML and nothing short
of compiling it shows the fault. The mistake is usually a branch left outside
its `xsl:choose`, or an `xsl:when` written where an `xsl:if` was meant.

Incorrect:

```xsl
<xsl:template match="/">
  <xsl:when test="@enabled">on</xsl:when>
</xsl:template>
```

Correct:

```xsl
<xsl:template match="/">
  <xsl:if test="@enabled">on</xsl:if>
</xsl:template>
```
