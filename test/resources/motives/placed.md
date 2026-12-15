# Placed

A fragment holding a template and an instruction is set in the body of a
template, where its own template nests, and a lone template is set among the
declarations.

Incorrect:

```xsl
<xsl:template match="a"/>
<xsl:if test="$b">
  <xsl:value-of select="."/>
</xsl:if>
```

Correct:

```xsl
<xsl:template match="a"/>
```
