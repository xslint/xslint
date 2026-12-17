# Undefined attribute set

From XSLT 2.0, a `use-attribute-sets` naming an `xsl:attribute-set` no module
of the stylesheet declares is static error `XTSE0710`, and the processor
refuses the whole stylesheet. It holds on `xsl:element`, `xsl:copy`,
`xsl:attribute-set` and, as `xsl:use-attribute-sets`, on a literal result
element. Names compare by namespace, so `doc:fonts` is not `fonts`. Correct
the name, or declare the attribute set in a module the stylesheet imports or
includes.

Incorrect:

```xsl
<xsl:stylesheet version="3.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
  <xsl:template match="/">
    <xsl:element name="p" use-attribute-sets="font"/>
  </xsl:template>
  <xsl:attribute-set name="fonts">
    <xsl:attribute name="face">serif</xsl:attribute>
  </xsl:attribute-set>
</xsl:stylesheet>
```

Correct:

```xsl
<xsl:stylesheet version="3.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
  <xsl:template match="/">
    <xsl:element name="p" use-attribute-sets="fonts"/>
  </xsl:template>
  <xsl:attribute-set name="fonts">
    <xsl:attribute name="face">serif</xsl:attribute>
  </xsl:attribute-set>
</xsl:stylesheet>
```

Left alone: XSLT 1.0, which defines no such error, modules no entry holds,
trees reaching past the linted files, uses a `use-when` may drop, and
top-level data.
