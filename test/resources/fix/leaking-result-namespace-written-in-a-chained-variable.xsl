<?xml version="1.0" encoding="UTF-8"?>
<!--
* SPDX-FileCopyrightText: Copyright (c) 2025-2026 Max Trunnikov
* SPDX-License-Identifier: MIT
-->
<xsl:stylesheet version="3.0" xmlns:e="urn:e" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
  <xsl:template match="/">
    <out>
      <xsl:variable name="v">e:x</xsl:variable>
      <xsl:variable name="w" select="string($v)"/>
      <xsl:attribute name="type" select="$w"/>
      <xsl:value-of select="count(//e:x)"/>
    </out>
  </xsl:template>
</xsl:stylesheet>
