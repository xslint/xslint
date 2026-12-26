<?xml version="1.0" encoding="UTF-8"?>
<!--
* SPDX-FileCopyrightText: Copyright (c) 2025-2026 Max Trunnikov
* SPDX-License-Identifier: MIT
-->
<!DOCTYPE xsl:stylesheet [
<!ENTITY % outer SYSTEM "declared.ent">
<!ENTITY lost "faded-q1.xsl">
<!ENTITY dir "modules">
<!ENTITY stem "&dir;/waned">
<!ENTITY kept "modules/present.xsl">
%outer;
]>
<xsl:stylesheet xmlns:xsl="http://www.w3.org/1999/XSL/Transform" version="3.0">
  <xsl:import href="&lost;"/>
  <xsl:import href="&dir;/present.xsl"/>
  <xsl:include href="&stem;-j4.xsl"/>
  <xsl:include href="&kept;"/>
  <xsl:include _href="{'&dir;/ebbed-p5.xsl'}"/>
  <xsl:include href="&far;"/>
  <xsl:template match="/">
    <xsl:value-of select="."/>
  </xsl:template>
</xsl:stylesheet>
