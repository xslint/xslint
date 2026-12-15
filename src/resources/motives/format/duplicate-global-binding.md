# Duplicate global binding

Every XSLT version forbids binding one global name twice at one import
precedence. From XSLT 2.0 it is static error `XTSE0630`, which Saxon raises for
1.0 too. Under 1.0, xsltproc refuses two variables, even below an importer
binding the name, and a parameter sharing a variable's name ignores what the
caller passes. An included module stands at its includer's precedence, so
including one twice binds its names twice. Keep one binding, or drop the
repeated include.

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

Left alone are a module no entry holds, a tree reaching past the linted
files, and a binding a `use-when` may drop.
