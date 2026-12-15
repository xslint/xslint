<?xml version="1.0" encoding="UTF-8"?>
<!--
* SPDX-FileCopyrightText: Copyright (c) 2025-2026 Max Trunnikov
* SPDX-License-Identifier: MIT
-->
<xsl:stylesheet xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
  <xsl:template match="/" priority="9" use-when="false()">
    <xsl:text>excluded</xsl:text>
  </xsl:template>
  <xsl:template match="/">
    <xsl:text>kept</xsl:text>
  </xsl:template>
</xsl:stylesheet>
