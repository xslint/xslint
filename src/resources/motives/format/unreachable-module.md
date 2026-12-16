# Unreachable module

A module no build runs is dead code. Left in the tree it still draws compile
errors for names it can no longer resolve, and a maintainer who repairs them
restores something nobody uses. List the stylesheets a build runs under
`entry:` in `.xslint.yml`, and each module those do not import or include,
directly or through another module, is reported once, with its name-resolution
errors folded into that report.

Incorrect:

```xsl
<!-- main.xsl -->
<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
  <xsl:template match="/"><done/></xsl:template>
</xsl:stylesheet>
<!-- orphan.xsl -->
<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
  <xsl:template match="/"><xsl:value-of select="$unknown"/></xsl:template>
</xsl:stylesheet>
```

Correct:

```xsl
<!-- main.xsl -->
<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
  <xsl:include href="part.xsl"/>
  <xsl:template match="/"><done/></xsl:template>
</xsl:stylesheet>
<!-- part.xsl -->
<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
  <xsl:template name="part"><part/></xsl:template>
</xsl:stylesheet>
```

Without `entry:`, every stylesheet is an entry point and nothing is reported.
