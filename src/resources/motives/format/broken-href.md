# Broken href

An `xsl:import` or `xsl:include` whose `href` names a missing file stops the
whole stylesheet from compiling (XTSE0165), usually after the module was
renamed or moved. A relative `href` resolves against its stylesheet's
directory.

An `href` holding a space, tab, newline, no-break space, control character,
or a `|`, `{` or `^` is no URI, and xsltproc and Saxon 12 refuse it.
Percent-encode the character, a space as `%20`.

Incorrect, where the module has moved to `lib/`:

```xsl
<xsl:stylesheet version="2.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
  <xsl:import href="common.xsl"/>
</xsl:stylesheet>
```

Correct:

```xsl
<xsl:stylesheet version="2.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
  <xsl:import href="lib/common.xsl"/>
</xsl:stylesheet>
```

Only a relative `href` is looked up on disk, and none under an `xml:base` or a
`use-when`, which may move or skip the module.
