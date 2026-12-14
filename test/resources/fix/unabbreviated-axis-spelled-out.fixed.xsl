<?xml version="1.0" encoding="UTF-8"?>
<!--
* SPDX-FileCopyrightText: Copyright (c) 2025-2026 Max Trunnikov
* SPDX-License-Identifier: MIT
-->
<xsl:stylesheet xmlns:xsl="http://www.w3.org/1999/XSL/Transform" version="3.0">
  <xsl:template match="@*|child::node()">
    <xsl:copy>
      <xsl:apply-templates select="@* | child::node()"/>
    </xsl:copy>
  </xsl:template>
  <xsl:template match="document-node()">
    <book>
      <xsl:apply-templates select="@id | child::*"/>
    </book>
  </xsl:template>
  <xsl:template match="child::chapter[../@id]">
    <section title="{parent::node()/child::title/@name}">
      <xsl:value-of select="./child::para, parent::node()[1]/@id"/>
      <xsl:apply-templates select="child::text() | parent::node()/child::note"/>
    </section>
  </xsl:template>
</xsl:stylesheet>
