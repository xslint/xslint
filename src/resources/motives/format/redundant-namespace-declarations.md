# Redundant namespace declarations

A prefix declared on the `xsl:stylesheet` or its host and never used sends its
reader looking for names it qualifies. Remove it.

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
prefix list, `xsl:namespace-alias`, a script, or text like `p:Server` outside
a message, assertion, comment or processing instruction. None is reported
where any serves at run time: `xsl:evaluate` without `namespace-context`, an
extension evaluate, `document('')` reading namespaces, or a name `key` and kin,
an `xs:QName` cast, or `error-code` computes. Where a literal result element
copies it unexcluded by `#all` since 2.0, removal changes the output.
