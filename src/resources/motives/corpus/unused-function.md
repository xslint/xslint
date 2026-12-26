# Unused function

A stylesheet function that no expression in the corpus calls, in its own
stylesheet or in one that imports it, is dead code: it costs the reader time and
drifts out of date unnoticed.

A call matches by namespace URI, local name, and arity, so a two-parameter
function stays dead under a call passing one, and one in a `select` its
`_select` overrules never runs. A function called only from functions never
reached is reported by `unreachable-function` instead. A function its package
publishes through `visibility` or `xsl:expose`, or an `xsl:override` declares,
is left alone: outside code calls it.

Incorrect:

```xsl
<xsl:stylesheet xmlns:xsl="http://www.w3.org/1999/XSL/Transform" xmlns:my="urn:my" version="3.0" id="format">
  <xsl:function name="my:format">
    <xsl:param name="value"/>
    <xsl:value-of select="$value"/>
  </xsl:function>
  <!-- my:format is never referenced in match or select -->
</xsl:stylesheet>
```

Correct:

```xsl
<xsl:stylesheet xmlns:xsl="http://www.w3.org/1999/XSL/Transform" xmlns:my="urn:my" version="3.0" id="format" exclude-result-prefixes="my">
  <xsl:output method="html"/>
  <xsl:function name="my:format">
    <xsl:param name="value"/>
    <xsl:value-of select="$value"/>
  </xsl:function>

  <xsl:template match="/">
    <p><xsl:value-of select="my:format(title)"/></p>
  </xsl:template>
</xsl:stylesheet>
```
