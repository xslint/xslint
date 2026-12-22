# Redundant namespace declarations

A namespace prefix declared on the `xsl:stylesheet` and never used sends its
reader looking for names it qualifies. Remove the declaration.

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

A prefix is used by a name it qualifies, a prefix list, or
`xsl:namespace-alias`. None is reported where a stylesheet may use any prefix
at run time: through `xsl:evaluate` without `namespace-context`, an EXSLT,
Saxon or Xalan evaluate, `document('')` reading its namespace nodes, or an
`xsl:element` or `xsl:attribute` name computed with no `namespace` that may
hold a prefix. Where a literal result element copies the namespace,
unexcluded by `#all` from XSLT 2.0 on, removing it changes the output.
