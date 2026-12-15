# Otherwise not last

A processor rejects an `xsl:choose` whose `xsl:otherwise` has another branch
after it, and a reader is misled into thinking that later branch can run.
`xsl:otherwise` is the default branch, taken only when no `xsl:when` matches,
so it comes last.

Incorrect:

```xsl
<xsl:choose>
  <xsl:otherwise>none</xsl:otherwise>
  <xsl:when test="@a">a</xsl:when>
</xsl:choose>
```

Correct:

```xsl
<xsl:choose>
  <xsl:when test="@a">a</xsl:when>
  <xsl:otherwise>none</xsl:otherwise>
</xsl:choose>
```
