<?xml version="1.0" encoding="UTF-8"?>
<!--
* SPDX-FileCopyrightText: Copyright (c) 2025-2026 Max Trunnikov
* SPDX-License-Identifier: MIT
-->
<xsl:stylesheet version="3.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
  <xsl:output method="text"/>
  <xsl:variable name="rows" select="/objects/o"/>
  <xsl:template match="/objects">
    <xsl:param name="rows" select="'v'"/>
    <xsl:variable name="o" select="o"/>
    <xsl:copy-of select="rows, $o"/>
    <xsl:iterate select="o">
      <xsl:param name="o" select="'w'"/>
      <xsl:copy-of select="o"/>
    </xsl:iterate>
  </xsl:template>
</xsl:stylesheet>
