# Duplicate function

Two `xsl:function` elements of one expanded name and arity at one import
precedence are static error `XTSE0770`, and the processor refuses the whole
stylesheet. Functions of different arities are distinct, names compare by
namespace, not prefix, and a module included twice declares its functions
twice. Rename one function, remove it or the repeated `xsl:include`, or move it
to an importing module, where the higher precedence makes it win.

Incorrect:

```xsl
<xsl:stylesheet version="3.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform"
                xmlns:my="urn:my">
  <xsl:template match="/">
    <xsl:value-of select="my:double(21)"/>
  </xsl:template>
  <xsl:function name="my:double">
    <xsl:param name="value"/>
    <xsl:sequence select="$value * 2"/>
  </xsl:function>
  <xsl:function name="my:double">
    <xsl:param name="number"/>
    <xsl:sequence select="$number + $number"/>
  </xsl:function>
</xsl:stylesheet>
```

Correct:

```xsl
<xsl:stylesheet version="3.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform"
                xmlns:my="urn:my">
  <xsl:function name="my:double">
    <xsl:param name="value"/>
    <xsl:sequence select="$value * 2"/>
  </xsl:function>
  <xsl:function name="my:double">
    <xsl:param name="value"/>
    <xsl:param name="times"/>
    <xsl:sequence select="$value * 2 * $times"/>
  </xsl:function>
</xsl:stylesheet>
```

Left alone: a function of the name and arity at a higher import precedence, a
`use-when` that may drop either or one of its parameters, and modules no entry
holds.
