<?xml version="1.0" encoding="UTF-8"?>
<!--
* SPDX-FileCopyrightText: Copyright (c) 2025-2026 Max Trunnikov
* SPDX-License-Identifier: MIT
-->
<xsl:stylesheet xmlns:xsl="http://www.w3.org/1999/XSL/Transform" xmlns:my="urn:my" exclude-result-prefixes="my">
  <xsl:function name="my:greeting">
    <xsl:value-of select="'hello'"/>
  </xsl:function>
  <xsl:template match="/">
    <xsl:value-of select="my:greeting()"/>
  </xsl:template>
</xsl:stylesheet>
