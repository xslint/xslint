<?xml version="1.0" encoding="UTF-8"?>
<!--
* SPDX-FileCopyrightText: Copyright (c) 2025-2026 Max Trunnikov
* SPDX-License-Identifier: MIT
-->
<xsl:stylesheet xmlns:xsl="http://www.w3.org/1999/XSL/Transform" version="3.0" id="example">
  <xsl:output method="xml"/>
  <template xmlns="urn:example:data" name="data">
    <xsl:for-each select="1 to 5">
      <xsl:text>Ignored</xsl:text>
      <xsl:sort select="."/>
    </xsl:for-each>
    <xsl:when test="1"/>
    <xsl:call-template name="nowhere"/>
    <out title="{1 +}">loose</out>
  </template>
  <xsl:template match="/">
    <done/>
  </xsl:template>
</xsl:stylesheet>
