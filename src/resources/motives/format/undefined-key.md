# Undefined key

A `key()` call naming a key no `xsl:key` of the stylesheet declares is dynamic
error `XTDE1260`, and the processor stops as the call runs. Names compare by
namespace, so `my:by-id` is not `by-id`. A string spelling no name fails alike:
a prefix bound nowhere, and before XSLT 3.0 a `Q{uri}by-id` or a padded name.
Correct the name, or declare the key.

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

Left alone: XSLT 1.0, which defines no such error, match patterns, names
worked out at run time, modules no entry holds, trees reaching past the linted
files, and calls a `use-when` may drop.
