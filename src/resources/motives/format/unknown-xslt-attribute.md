# Unknown XSLT attribute

An XSLT 2.0 or 3.0 processor refuses to compile a stylesheet whose literal
result element carries an attribute in the XSLT namespace that no version
defines there. An XSLT 1.0 processor ignores it without a word, which is
worse: a misspelled `xsl:exclude-result-prefix` leaves the namespace it meant
to drop in the output. Only the attributes XSLT defines for a literal result
element may stand there, and a shadow spelling like `xsl:_use-when` belongs on
an XSLT element alone, unprefixed. Correct the name, or drop the attribute.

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
