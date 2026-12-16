# Element newer than the XSLT version

A stylesheet promises to run on a processor of the version in force, the
nearest `version` (or `xsl:version`) declared above an element. Such a
processor rejects an XSLT element a later version introduced: XSLT 1.0 has no
`xsl:for-each-group` or `xsl:function`, and XSLT 2.0 has no `xsl:iterate` or
`xsl:try`. Rewrite the element with what the version in force defines, or
raise that version.

Incorrect:

```xsl
<xsl:stylesheet xmlns:xsl="http://www.w3.org/1999/XSL/Transform" version="2.0">
  <xsl:template match="/objects">
    <xsl:iterate select="*">
      <xsl:copy-of select="."/>
    </xsl:iterate>
  </xsl:template>
</xsl:stylesheet>
```

Correct:

```xsl
<xsl:stylesheet xmlns:xsl="http://www.w3.org/1999/XSL/Transform" version="2.0">
  <xsl:template match="/objects">
    <xsl:for-each select="*">
      <xsl:copy-of select="."/>
    </xsl:for-each>
  </xsl:template>
</xsl:stylesheet>
```
