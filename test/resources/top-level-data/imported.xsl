<?xml version="1.0" encoding="UTF-8"?>
<!--
* SPDX-FileCopyrightText: Copyright (c) 2025-2026 Max Trunnikov
* SPDX-License-Identifier: MIT
-->
<xsl:stylesheet xmlns:xsl="http://www.w3.org/1999/XSL/Transform" xmlns:doc="urn:doc" version="3.0">
  <doc:example>
    <xsl:import href="library.xsl"/>
  </doc:example>
  <xsl:template match="/">
    <out title="{$heading}"/>
  </xsl:template>
</xsl:stylesheet>
