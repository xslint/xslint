<?xml version="1.0" encoding="UTF-8"?>
<!--
* SPDX-FileCopyrightText: Copyright (c) 2025-2026 Max Trunnikov
* SPDX-License-Identifier: MIT
-->
<!DOCTYPE xsl:stylesheet [<!ENTITY cond "$a &lt; 3 and 'x &amp; y' = $b &#62; &#x32;">]>
<xsl:stylesheet xmlns:xsl="http://www.w3.org/1999/XSL/Transform" version="1.0">
  <xsl:template match="/">
    <xsl:if test="&cond;">yes</xsl:if>
  </xsl:template>
</xsl:stylesheet>
