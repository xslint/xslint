# Empty choose

A processor rejects an `xsl:choose` holding no `xsl:when`, since XSLT requires
at least one. Read loosely, an `xsl:choose` holding only an `xsl:otherwise`
always runs that branch, so the `xsl:choose` adds nothing: keep the content
and drop the wrapper, or add the `xsl:when` that was meant.

Incorrect:

```xsl
<xsl:template match="/objects">
  <xsl:choose>
    <xsl:otherwise>
      <xsl:text>fallback</xsl:text>
    </xsl:otherwise>
  </xsl:choose>
</xsl:template>
```

Correct:

```xsl
<xsl:template match="/objects">
  <xsl:text>fallback</xsl:text>
</xsl:template>
```
