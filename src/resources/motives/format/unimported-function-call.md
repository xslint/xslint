# Unimported function call

A call to a stylesheet function that no module of the calling stylesheet
declares is static error `XPST0017`, and the processor refuses the whole
stylesheet. A function is known by its expanded name and its arity, and it
reaches only the stylesheets that import or include the module declaring it.
Another module of the linted files declares this one, so the call is a
forgotten `xsl:import` or `xsl:include`.

Incorrect:

```xsl
<!-- a.xsl -->
<xsl:stylesheet version="3.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform"
  xmlns:my="urn:my">
  <xsl:template match="/">
    <xsl:value-of select="my:twice(2)"/>
  </xsl:template>
</xsl:stylesheet>
<!-- b.xsl -->
<xsl:stylesheet version="3.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform"
  xmlns:my="urn:my">
  <xsl:function name="my:twice">
    <xsl:param name="number"/>
    <xsl:sequence select="$number * 2"/>
  </xsl:function>
</xsl:stylesheet>
```

Correct:

```xsl
<!-- a.xsl -->
<xsl:stylesheet version="3.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform"
  xmlns:my="urn:my">
  <xsl:include href="b.xsl"/>
  <xsl:template match="/">
    <xsl:value-of select="my:twice(2)"/>
  </xsl:template>
</xsl:stylesheet>
<!-- b.xsl -->
<xsl:stylesheet version="3.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform"
  xmlns:my="urn:my">
  <xsl:function name="my:twice">
    <xsl:param name="number"/>
    <xsl:sequence select="$number * 2"/>
  </xsl:function>
</xsl:stylesheet>
```

Left alone: functions no linted file declares, modules no entry holds, trees
reaching past the linted files, and calls a `use-when` may drop or top-level
data holds.
