<?xml version="1.0" encoding="UTF-8"?>
<!--
* SPDX-FileCopyrightText: Copyright (c) 2025-2026 Max Trunnikov
* SPDX-License-Identifier: MIT
-->
<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
  <xsl:template match="/">
    <report xsl:version="2.0">
      <xsl:sequence select="if (item) then item else 'empty'"/>
    </report>
  </xsl:template>
</xsl:stylesheet>
