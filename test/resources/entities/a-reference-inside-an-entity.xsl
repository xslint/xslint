<?xml version="1.0"?>
<!DOCTYPE xsl:stylesheet [<!ENTITY cond "$a &lt; 3 and 'x &amp; y' = $b &#62; &#x32;">]>
<xsl:stylesheet xmlns:xsl="http://www.w3.org/1999/XSL/Transform" version="1.0">
  <xsl:template match="/">
    <xsl:if test="&cond;">yes</xsl:if>
  </xsl:template>
</xsl:stylesheet>
