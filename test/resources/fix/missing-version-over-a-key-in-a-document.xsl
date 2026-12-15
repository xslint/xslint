<?xml version="1.0" encoding="UTF-8"?>
<!--
* SPDX-FileCopyrightText: Copyright (c) 2025-2026 Max Trunnikov
* SPDX-License-Identifier: MIT
-->
<xsl:stylesheet xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
  <xsl:key name="items" match="item" use="."/>
  <xsl:template match="/">
    <xsl:value-of select="count(key('items', 'a', /))"/>
  </xsl:template>
</xsl:stylesheet>
