# Empty fallback

An `xsl:fallback` runs where a processor cannot run its parent: an extension
element it lacks, or an XSLT instruction newer than it knows. Without one the
processor reports an error. An empty one makes it output nothing there and
say nothing, so the stylesheet writes different results on different
processors unnoticed. Under an instruction the processor does run, the
fallback is dead code. Report the gap with `xsl:message`, or write the output
the parent would have.

Incorrect:

```xsl
<my:thing xmlns:my="urn:x" xsl:extension-element-prefixes="my">
  <xsl:fallback/>
</my:thing>
```

Correct:

```xsl
<my:thing xmlns:my="urn:x" xsl:extension-element-prefixes="my">
  <xsl:fallback>
    <xsl:message terminate="yes">my:thing is unavailable</xsl:message>
  </xsl:fallback>
</my:thing>
```

Whitespace, comments and processing instructions count as empty. Under
`xml:space="preserve"` the whitespace is output, and the fallback is left
alone.
