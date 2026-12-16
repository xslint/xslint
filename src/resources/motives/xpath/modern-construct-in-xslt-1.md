# Modern construct in a 1.0 stylesheet

A stylesheet whose version in force is below 2.0 promises to run on an XSLT 1.0
processor, which rejects the `as` attribute XSLT 2.0 added to declare a type.
Drop the type from the variable, parameter or template, or raise the version
to 2.0.

Incorrect:

```xsl
<xsl:stylesheet xmlns:xsl="http://www.w3.org/1999/XSL/Transform" version="1.0">
  <xsl:template match="/objects">
    <xsl:variable name="items" as="node()*" select="*"/>
    <xsl:copy-of select="$items"/>
  </xsl:template>
</xsl:stylesheet>
```

Correct:

```xsl
<xsl:stylesheet xmlns:xsl="http://www.w3.org/1999/XSL/Transform" version="1.0">
  <xsl:template match="/objects">
    <xsl:variable name="items" select="*"/>
    <xsl:copy-of select="$items"/>
  </xsl:template>
</xsl:stylesheet>
```

The check covers an `as` attribute on `xsl:param`, `xsl:template`,
`xsl:variable` and `xsl:with-param`.
