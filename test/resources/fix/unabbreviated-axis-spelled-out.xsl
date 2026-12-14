<?xml version="1.0" encoding="UTF-8"?>
<!--
* SPDX-FileCopyrightText: Copyright (c) 2025-2026 Max Trunnikov
* SPDX-License-Identifier: MIT
-->
<xsl:stylesheet xmlns:xsl="http://www.w3.org/1999/XSL/Transform" version="3.0">
  <xsl:template match="@*|node()">
    <xsl:copy>
      <xsl:apply-templates select="@* | node()"/>
    </xsl:copy>
  </xsl:template>
  <xsl:template match="document-node()">
    <book>
      <xsl:apply-templates select="attribute::id | *"/>
    </book>
  </xsl:template>
  <xsl:template match="chapter[../@id]">
    <section title="{../title/@name}">
      <xsl:value-of select="self::node()/child::para, ..[1]/@id"/>
      <xsl:apply-templates select="text() | parent::node()/note"/>
    </section>
  </xsl:template>
</xsl:stylesheet>
