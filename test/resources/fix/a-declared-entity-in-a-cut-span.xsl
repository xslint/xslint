<?xml version="1.0" encoding="UTF-8"?>
<!--
* SPDX-FileCopyrightText: Copyright (c) 2025-2026 Max Trunnikov
* SPDX-License-Identifier: MIT
-->
<!DOCTYPE xsl:stylesheet [
<!ENTITY mod "lib.xsl">
<!ENTITY yes "yes">
]>
<xsl:stylesheet version="3.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
  <xsl:include href="&mod;"/>
  <xsl:include href="&mod;"/>
  <xsl:template match="/">
    <xsl:text disable-output-escaping="&yes;">plain</xsl:text>
  </xsl:template>
</xsl:stylesheet>
