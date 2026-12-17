# Literal text outside `xsl:text`

Text typed straight into an instruction comes out with the line breaks and
indentation around it, since a stylesheet drops a text node only when it is
whitespace alone: the incorrect example below writes `By` indented on a line
of its own, ahead of the name. `xsl:text` writes exactly what it holds. Text
inside `xsl:variable`, `xsl:param`, `xsl:with-param`, `xsl:value-of`,
`xsl:sequence`, `xsl:attribute`, `xsl:namespace`, `xsl:comment`,
`xsl:processing-instruction`, `xsl:message`, `xsl:assert`, or an element
outside the XSLT namespace is left alone.

Incorrect:

```xsl
<xsl:if test="@author">
  By
  <xsl:value-of select="@author"/>
</xsl:if>
```

Correct:

```xsl
<xsl:if test="@author">
  <xsl:text>By </xsl:text>
  <xsl:value-of select="@author"/>
</xsl:if>
```
