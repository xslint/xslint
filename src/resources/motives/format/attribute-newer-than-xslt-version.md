# Attribute newer than XSLT version

A processor reads a stylesheet in the XSLT version it declares, and an
attribute a later version introduced is one it rejects or skips. The skip is
the worse case: an XSLT 1.0 processor ignores `tunnel="yes"` without a word,
the parameter never tunnels, and the template downstream reads an empty value.
Raise the version to the one the attribute needs, or write what the declared
version offers.

Incorrect:

```xsl
<xsl:stylesheet xmlns:xsl="http://www.w3.org/1999/XSL/Transform" version="1.0">
  <xsl:template match="item">
    <xsl:param name="depth" tunnel="yes"/>
    <xsl:value-of select="$depth"/>
  </xsl:template>
</xsl:stylesheet>
```

Correct:

```xsl
<xsl:stylesheet xmlns:xsl="http://www.w3.org/1999/XSL/Transform" version="2.0">
  <xsl:template match="item">
    <xsl:param name="depth" tunnel="yes"/>
    <xsl:value-of select="$depth"/>
  </xsl:template>
</xsl:stylesheet>
```
