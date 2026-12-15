<?xml version="1.0" encoding="UTF-8"?>
<!--
* SPDX-FileCopyrightText: Copyright (c) 2025-2026 Max Trunnikov
* SPDX-License-Identifier: MIT
-->
<xsl:stylesheet xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
  <xsl:template match="/">
    <xsl:iterate select="//item">
      <xsl:fallback>
        <xsl:value-of select="count(//item)"/>
      </xsl:fallback>
    </xsl:iterate>
  </xsl:template>
</xsl:stylesheet>
