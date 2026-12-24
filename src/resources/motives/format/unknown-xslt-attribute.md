# Unknown XSLT attribute

A literal result element may carry only the attributes XSLT defines for it
in its namespace, `xsl:use-when` and `xsl:exclude-result-prefixes` among
them. Any other name there is an error, and an XSLT 2.0 or 3.0 processor
refuses to compile the stylesheet over it. A misspelled name draws it, and so
does a shadow spelling like `xsl:_use-when`, which only an XSLT element
accepts, and only unprefixed. Correct the name, or drop the attribute.

Incorrect:

```xsl
<xsl:stylesheet xmlns:xsl="http://www.w3.org/1999/XSL/Transform" version="3.0">
  <xsl:template match="item">
    <entry xsl:inherit-namespace="no"/>
  </xsl:template>
</xsl:stylesheet>
```

Correct:

```xsl
<xsl:stylesheet xmlns:xsl="http://www.w3.org/1999/XSL/Transform" version="3.0">
  <xsl:template match="item">
    <entry xsl:inherit-namespaces="no"/>
  </xsl:template>
</xsl:stylesheet>
```
