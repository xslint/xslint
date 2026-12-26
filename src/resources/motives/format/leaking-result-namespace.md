# Leaking result namespace

A literal result element copies every namespace in scope into the result, so a
prefix only the stylesheet's logic uses (`xs` in `as="xs:integer"`) lands on
output that never uses it. List it in `exclude-result-prefixes` on the
stylesheet root, the embedded `xsl:stylesheet` even where its host declares
it: expressions still use it, and the output drops it.

Incorrect:

```xsl
<xsl:stylesheet version="2.0"
  xmlns:xsl="http://www.w3.org/1999/XSL/Transform"
  xmlns:xs="http://www.w3.org/2001/XMLSchema">
  <xsl:template match="/">
    <object>
      <xsl:value-of select="1 cast as xs:integer"/>
    </object>
  </xsl:template>
</xsl:stylesheet>
<!-- <object> is serialized as <object xmlns:xs="..."> -->
```

Correct:

```xsl
<xsl:stylesheet version="2.0"
  xmlns:xsl="http://www.w3.org/1999/XSL/Transform"
  xmlns:xs="http://www.w3.org/2001/XMLSchema"
  exclude-result-prefixes="xs">
  <xsl:template match="/">
    <object>
      <xsl:value-of select="1 cast as xs:integer"/>
    </object>
  </xsl:template>
</xsl:stylesheet>
```

A literal result element, a simplified stylesheet's root among them, spells it
`xsl:exclude-result-prefixes`, for itself and its content alone, as with
`xsl:extension-element-prefixes`. Any prefix bound to a URI excludes it, so one
written in a value or text, as `<xsl:if>xs:string</xsl:if>`, stays declared.
