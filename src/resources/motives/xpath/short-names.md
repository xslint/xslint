# Short names

A single-character name tells a reader nothing about what it holds. At the use
site a binding is just `$f`, and every reader of the template has to go back to
the declaration to learn what it is for.

Incorrect:

```xsl
<xsl:stylesheet xmlns:xsl="http://www.w3.org/1999/XSL/Transform" xmlns:xs="http://www.w3.org/2001/XMLSchema" version="3.0" id="indent">
  <xsl:template match="item">
    <xsl:call-template name="indent">
      <xsl:with-param name="d" select="count(ancestor::*)"/>
    </xsl:call-template>
  </xsl:template>
  <xsl:template name="indent">
    <xsl:param name="d" as="xs:integer"/>
    <xsl:value-of select="string-join((for $i in 1 to $d return '  '), '')"/>
  </xsl:template>
</xsl:stylesheet>
```

Correct:

```xsl
<xsl:stylesheet xmlns:xsl="http://www.w3.org/1999/XSL/Transform" xmlns:xs="http://www.w3.org/2001/XMLSchema" version="3.0" id="indent">
  <xsl:template match="item">
    <xsl:call-template name="indent">
      <xsl:with-param name="depth" select="count(ancestor::*)"/>
    </xsl:call-template>
  </xsl:template>
  <xsl:template name="indent">
    <xsl:param name="depth" as="xs:integer"/>
    <xsl:value-of select="string-join((for $i in 1 to $depth return '  '), '')"/>
  </xsl:template>
</xsl:stylesheet>
```

The check covers `xsl:variable`, `xsl:param`, `xsl:template`, and
`xsl:function`, and measures the local part with the gaps at its edges
dropped, so `eo:k` and `name=" k "` are as short as `k`. An `xsl:with-param` is
left alone, since its name is fixed where the parameter is declared.
