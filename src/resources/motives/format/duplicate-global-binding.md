# Duplicate global binding

XSLT 1.0 forbids binding a global name twice at one import precedence. From 2.0
it is static error `XTSE0630` unless a binding of the name stands higher, and
Saxon judges 1.0 that way too. xsltproc refuses two variables even then; with a
param beside a variable, which value wins, if any, depends on where the pair
stands. Including a module twice binds its names twice, since it shares its
includer's precedence. Keep one binding, or drop the repeated include.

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

Left alone: modules no entry holds, trees reaching past the linted files, and
bindings a `use-when` may drop.
