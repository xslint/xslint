<?xml version="1.0" encoding="UTF-8"?>
<!--
* SPDX-FileCopyrightText: Copyright (c) 2025-2026 Max Trunnikov
* SPDX-License-Identifier: MIT
-->
<xsl:stylesheet version="2.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
  <xsl:template match="/">
    <!-- xslint-disable-next-line no-rule-but-in-this-fixture -->
    <xsl:value-of select="row[position()  =  1]"/>
  </xsl:template>
</xsl:stylesheet>
