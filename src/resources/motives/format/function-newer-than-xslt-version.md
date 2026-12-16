# Function newer than the XSLT version in force

A stylesheet's `version` promises which processors can run it, and the
function library grew with the language: `upper-case` arrived with XPath 2.0,
`serialize` with 3.0. A newer processor runs the call anyway, so the fault
surfaces only where a processor of the declared version meets it: xsltproc
refuses `upper-case` as an unregistered function, and Saxon 9.1 refuses
`serialize` in a 2.0 stylesheet. Raise the `version`, or call what the
declared version defines.

Incorrect (`serialize` is XPath 3.0):

```xsl
<xsl:stylesheet xmlns:xsl="http://www.w3.org/1999/XSL/Transform" version="2.0">
  <xsl:template match="item">
    <xsl:value-of select="serialize(.)"/>
  </xsl:template>
</xsl:stylesheet>
```

Correct (the copy the 2.0 library offers):

```xsl
<xsl:stylesheet xmlns:xsl="http://www.w3.org/1999/XSL/Transform" version="2.0">
  <xsl:template match="item">
    <xsl:copy-of select="."/>
  </xsl:template>
</xsl:stylesheet>
```
