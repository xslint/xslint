<?xml version="1.0" encoding="UTF-8"?>
<!--
* SPDX-FileCopyrightText: Copyright (c) 2025-2026 Max Trunnikov
* SPDX-License-Identifier: MIT
-->
<xsl:stylesheet version="3.0" xmlns:e="urn:e" xmlns:g="urn:e" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
  <xsl:template match="/">
    <out type="g:x">
      <xsl:value-of select="count(//e:x)"/>
    </out>
  </xsl:template>
</xsl:stylesheet>
