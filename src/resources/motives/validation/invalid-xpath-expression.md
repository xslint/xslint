# Invalid XPath expression

A malformed expression stops the transformation when the processor reaches it.
Every place one stands is read: an attribute holding XPath (`select`, `test`,
`use-when`), a pattern (`match`, `count`, `from`), and each `{...}` of a value
template, though 3.0 lets one hold nothing but comments. An unmatched brace is
malformed too; double a literal one. A pattern names no `parent`, `ancestor`,
`following` or `preceding` step outside a predicate. Syntax a later XSLT
version admits is reported by `syntax-newer-than-xslt-version` instead.

Incorrect (`==` is not an XPath operator):

```xsl
<xsl:if test="foo(a) == 'hello'">
  <xsl:value-of select="."/>
</xsl:if>
```

Correct:

```xsl
<xsl:if test="foo(a) = 'hello'">
  <xsl:value-of select="."/>
</xsl:if>
```

Incorrect (a pattern cannot look sideways):

```xsl
<xsl:template match="following-sibling::para">
  <xsl:value-of select="."/>
</xsl:template>
```

Correct (a predicate may look anywhere):

```xsl
<xsl:template match="para[preceding-sibling::*]">
  <xsl:value-of select="."/>
</xsl:template>
```

Incorrect:

```xsl
<td class="col-{position()"/>
```

Correct:

```xsl
<td class="col-{position()}"/>
```
