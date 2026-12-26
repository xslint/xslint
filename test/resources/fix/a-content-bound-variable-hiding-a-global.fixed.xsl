<?xml version="1.0" encoding="UTF-8"?>
<!--
* SPDX-FileCopyrightText: Copyright (c) 2025-2026 Max Trunnikov
* SPDX-License-Identifier: MIT
-->
<xsl:stylesheet version="3.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
  <xsl:output method="text"/>
  <xsl:variable name="rows" select="/objects/o"/>
  <xsl:template match="/objects">
    <xsl:variable name="rows">v</xsl:variable>
    <xsl:variable name="o" select="o"/>
    <xsl:copy-of select="rows, $o"/>
    <xsl:for-each select="$o">
      <xsl:variable name="o">w</xsl:variable>
      <xsl:copy-of select="o"/>
    </xsl:for-each>
  </xsl:template>
</xsl:stylesheet>
