# Redundant namespace declarations

A prefix the `xsl:stylesheet` declares and never uses sends its reader looking
for names it qualifies. Remove the declaration.

Incorrect:

```xsl
<xsl:stylesheet xmlns:xsl="http://www.w3.org/1999/XSL/Transform" xmlns:foo="urn:foo" version="2.0">
  <!-- the foo prefix is never used anywhere -->
</xsl:stylesheet>
```

Correct:

```xsl
<xsl:stylesheet xmlns:xsl="http://www.w3.org/1999/XSL/Transform" version="2.0">
  <!-- only namespaces that are actually used are declared -->
</xsl:stylesheet>
```

A prefix is used by a name it qualifies, even under `use-when="false()"`, a
prefix list, `xsl:namespace-alias`, or an extension script naming it. None is
reported where any prefix may serve at run time: `xsl:evaluate` without
`namespace-context`, an EXSLT, Saxon or Xalan evaluate, `document('')` reading
namespace nodes, or an `xsl:element` or `xsl:attribute` name computed with no
`namespace` possibly holding one. Where a literal result element copies the
namespace, unexcluded by `#all` from XSLT 2.0 on, removal changes the output.
