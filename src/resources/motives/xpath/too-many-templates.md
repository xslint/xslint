# Too many templates

A stylesheet that declares ten or more templates has grown too large to read
in one file, whatever the size of each template, and an XSLT 3.0 package is
held to the same bar as a stylesheet or a transform. Split it into smaller modules
and pull them together with `xsl:import` or `xsl:include`, so each file holds a
cohesive handful of templates.

Incorrect:

```xsl
<xsl:stylesheet version="2.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
  <xsl:template match="title"><h1><xsl:apply-templates/></h1></xsl:template>
  <xsl:template match="subtitle"><h2><xsl:apply-templates/></h2></xsl:template>
  <xsl:template match="table"><table><xsl:apply-templates/></table></xsl:template>
  <xsl:template match="row"><tr><xsl:apply-templates/></tr></xsl:template>
  <xsl:template match="cell"><td><xsl:apply-templates/></td></xsl:template>
  <xsl:template match="quote"><q><xsl:apply-templates/></q></xsl:template>
  <xsl:template match="emphasis"><em><xsl:apply-templates/></em></xsl:template>
  <xsl:template match="code"><code><xsl:apply-templates/></code></xsl:template>
  <xsl:template match="link"><a href="{@href}"><xsl:apply-templates/></a></xsl:template>
  <xsl:template match="image"><img src="{@src}"/></xsl:template>
</xsl:stylesheet>
```

Correct:

```xsl
<xsl:stylesheet version="2.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
  <xsl:import href="headings.xsl"/>
  <xsl:import href="tables.xsl"/>
  <xsl:import href="inline.xsl"/>
</xsl:stylesheet>
```
