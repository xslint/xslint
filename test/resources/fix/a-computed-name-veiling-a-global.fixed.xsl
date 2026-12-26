<?xml version="1.0" encoding="UTF-8"?>
<!--
* SPDX-FileCopyrightText: Copyright (c) 2025-2026 Max Trunnikov
* SPDX-License-Identifier: MIT
-->
<xsl:stylesheet version="3.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
  <xsl:output method="text"/>
  <xsl:param name="computed" static="yes" select="'rows'"/>
  <xsl:variable name="rows" select="/objects/o"/>
  <xsl:template match="/objects">
    <xsl:variable _name="{$computed}" select="'v'"/>
    <xsl:variable name="kids" select="o"/>
    <xsl:copy-of select="rows, $kids"/>
    <xsl:for-each select=".">
      <xsl:copy-of select="rows"/>
    </xsl:for-each>
  </xsl:template>
</xsl:stylesheet>
