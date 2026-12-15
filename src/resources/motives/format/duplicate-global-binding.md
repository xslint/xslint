# Duplicate global binding

A stylesheet binding one global name twice at the same import precedence is
static error `XTSE0630`, and the processor refuses it before it transforms
anything. Top-level `xsl:variable` and `xsl:param` share one set of names, and
a module pulled in through `xsl:include` stands at the precedence of the module
including it. Through `xsl:import` the importing module's binding wins
instead. Names compare as expanded QNames. Keep one binding, or rename one.

Incorrect:

```xsl
<xsl:stylesheet version="3.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
  <xsl:param name="title"/>
  <xsl:variable name="title" select="'Report'"/>
  <xsl:template match="/">
    <h1>
      <xsl:value-of select="$title"/>
    </h1>
  </xsl:template>
</xsl:stylesheet>
```

Correct:

```xsl
<xsl:stylesheet version="3.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
  <xsl:param name="title" select="'Report'"/>
  <xsl:template match="/">
    <h1>
      <xsl:value-of select="$title"/>
    </h1>
  </xsl:template>
</xsl:stylesheet>
```

A module no entry stylesheet holds, a stylesheet that may draw on modules
outside the linted files, and a binding a `use-when` may drop are left alone.
