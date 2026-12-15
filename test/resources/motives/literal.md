# Literal

A literal result element whose local name is a declaration's is set in the
body of a template, since it is no XSLT element.

Incorrect:

```xsl
<xsl:stylesheet version="3.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform"/>
```

Correct:

```xsl
<output>
  <xsl:value-of select="."/>
</output>
```
