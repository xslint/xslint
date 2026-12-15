# Import not first

Before XSLT 3.0, every `xsl:import` must precede all other top-level elements,
an `xsl:include` or a user-defined data element among them. Saxon 9, a 2.0
processor, refuses a stylesheet that imports any later, and so does xsltproc.
XSLT 3.0 dropped the rule, so a stylesheet declaring 3.0 may import anywhere.
Move the imports up in the order they stand, since that order sets their
precedence. An import, or an element in front of it, that a plain `use-when`
may drop is not reported. A shadow `_use-when` hides nothing, since no
processor before 3.0 reads one.

Incorrect:

```xsl
<xsl:stylesheet xmlns:xsl="http://www.w3.org/1999/XSL/Transform" version="2.0">
  <xsl:output method="xml"/>
  <xsl:import href="specials.xsl"/>
</xsl:stylesheet>
```

Correct:

```xsl
<xsl:stylesheet xmlns:xsl="http://www.w3.org/1999/XSL/Transform" version="2.0">
  <xsl:import href="specials.xsl"/>
  <xsl:output method="xml"/>
</xsl:stylesheet>
```
