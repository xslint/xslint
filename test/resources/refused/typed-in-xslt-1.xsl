<?xml version="1.0" encoding="UTF-8"?>
<!--
* SPDX-FileCopyrightText: Copyright (c) 2025-2026 Max Trunnikov
* SPDX-License-Identifier: MIT
-->
<xsl:stylesheet xmlns:xsl="http://www.w3.org/1999/XSL/Transform" id="typed" version="1.0">
  <xsl:param name="depth" as="item()" select="2"/>
  <xsl:template match="/" as="item()*">
    <xsl:variable name="items" as="node()*" select="*"/>
    <xsl:call-template name="outline">
      <xsl:with-param name="items" as="node()*" select="$items"/>
    </xsl:call-template>
  </xsl:template>
  <xsl:template name="outline" _as="{'item()*'}">
    <xsl:param name="items"/>
    <xsl:copy-of select="$items[$depth]"/>
  </xsl:template>
</xsl:stylesheet>
