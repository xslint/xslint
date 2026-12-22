# Stylesheet has no templates

A stylesheet or package that declares nothing at all contributes nothing to a
transformation: it produces no output and exports nothing to an importer.
Usually it is a file somebody started and never wrote. Fill it, or, if it is a
customisation hook another stylesheet imports, say so in a comment.

Any top-level XSLT element counts as a declaration, so a module holding only
an `xsl:output`, an `xsl:import`, or a key is left alone. So does a vendor's
extension declaration: EXSLT `func:function` or `func:script`, `msxsl:script`,
Xalan's `component`, or Saxon's `function`, `script`, `collation`, `handler`,
`preview`, `import-query`, `item-type`, or `type-alias`.

Incorrect:

```xsl
<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform"/>
```

Correct:

```xsl
<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform"
  xmlns:func="http://exslt.org/functions" xmlns:my="urn:example:my"
  extension-element-prefixes="func">
  <func:function name="my:double">
    <xsl:param name="number"/>
    <func:result select="$number * 2"/>
  </func:function>
</xsl:stylesheet>
```
