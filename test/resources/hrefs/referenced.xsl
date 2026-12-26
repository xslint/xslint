<?xml version="1.0" encoding="UTF-8"?>
<!--
* SPDX-FileCopyrightText: Copyright (c) 2025-2026 Max Trunnikov
* SPDX-License-Identifier: MIT
-->
<xsl:stylesheet xmlns:xsl="http://www.w3.org/1999/XSL/Transform" version="3.0">
  <xsl:import href="modules/present&#x2E;xsl"/>
  <xsl:import href="modules&#47;present&#46;xsl"/>
  <xsl:include href="gone&#46;xsl"/>
  <xsl:include href="modules&#x2F;faded-v2&#46;xsl"/>
  <xsl:include _href="{'lapsed-t8&#46;xsl'}"/>
  <xsl:include href="amp&amp;r-z1.xsl"/>
  <xsl:include href="hash&#35;x-c5.xsl"/>
  <xsl:template match="/">
    <xsl:value-of select="."/>
  </xsl:template>
</xsl:stylesheet>
