# Unimported function call

From XSLT 2.0, a call to a stylesheet function no module of the calling
stylesheet declares is static error `XPST0017`, and the processor refuses the
whole stylesheet. Functions are global: every module of a stylesheet sees each
one, known by its expanded name and arity. Another linted module declares this
one, but no stylesheet compiling the caller holds that module, so an
`xsl:import` or `xsl:include` is missing.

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
reaching past the linted files, calls at version 1.0, and calls a `use-when`
may drop or top-level data holds.
