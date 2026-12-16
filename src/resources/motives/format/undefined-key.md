# Undefined key

A `key()` call naming a key no `xsl:key` of the stylesheet declares is dynamic
error `XTDE1260`, and the processor stops the transformation as the call runs.
Names compare by namespace, so `my:by-id` is not `by-id`. Correct the name, or
declare the key in a module the stylesheet imports or includes.

Incorrect:

```xsl
<xsl:stylesheet version="3.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
  <xsl:key name="by-id" match="item" use="@id"/>
  <xsl:template match="/">
    <xsl:copy-of select="key('by-name', 'first')"/>
  </xsl:template>
</xsl:stylesheet>
```

Correct:

```xsl
<xsl:stylesheet version="3.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
  <xsl:key name="by-id" match="item" use="@id"/>
  <xsl:template match="/">
    <xsl:copy-of select="key('by-id', 'first')"/>
  </xsl:template>
</xsl:stylesheet>
```

Left alone: names worked out at run time, modules no entry holds, trees
reaching past the linted files, and calls a `use-when` may drop.
