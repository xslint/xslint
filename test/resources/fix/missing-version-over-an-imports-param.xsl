<?xml version="1.0" encoding="UTF-8"?>
<!--
* SPDX-FileCopyrightText: Copyright (c) 2025-2026 Max Trunnikov
* SPDX-License-Identifier: MIT
-->
<xsl:stylesheet xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
  <xsl:template match="item">
    <xsl:apply-imports>
      <xsl:with-param name="depth" select="1"/>
    </xsl:apply-imports>
  </xsl:template>
</xsl:stylesheet>
