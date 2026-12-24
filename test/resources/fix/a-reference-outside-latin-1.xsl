<?xml version="1.0" encoding="UTF-8"?>
<!--
* SPDX-FileCopyrightText: Copyright (c) 2025-2026 Max Trunnikov
* SPDX-License-Identifier: MIT
-->
<xsl:stylesheet xmlns:xsl="http://www.w3.org/1999/XSL/Transform" version="1.0">
  <xsl:template match="menu">
    <xsl:if test="not(not(title = &quot;&#x4E2D;&quot;))">x</xsl:if>
  </xsl:template>
</xsl:stylesheet>
