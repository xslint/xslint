# Can use abbreviated axis specifier

`child::chapter/attribute::id` selects what `chapter/@id` selects, so mixing
them leaves readers asking how they differ and hides one from a search for the
other. Keep one form per axis, short by default.

Incorrect:

```xsl
<xsl:value-of select="child::title"/>
<xsl:value-of select="attribute::name"/>
<xsl:apply-templates select="parent::node()"/>
<xsl:copy-of select="self::node()"/>
```

Correct:

```xsl
<xsl:value-of select="title"/>
<xsl:value-of select="@name"/>
<xsl:apply-templates select=".."/>
<xsl:copy-of select="."/>
```

Setting the `child`, `attribute` or `parent` pair `verbose` reports the short
form instead:

```yaml
rules:
  unabbreviated-axis: [warning, {prefer: {parent: verbose}}]
```

`self` stays short: from 2.0, `.` may be an atomic item, where `self::node()`
is an error. In a pattern only the `child` and `attribute` pairs are flagged.
On XSLT 1.0, `.[1]` is a syntax error, so write `(.)[1]` for
`self::node()[1]`. `child::` stays before `attribute()`, `schema-attribute()`,
`namespace-node()` and `document-node()`, which may default to another axis.
