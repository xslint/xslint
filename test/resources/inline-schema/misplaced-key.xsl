<?xml version="1.0" encoding="UTF-8"?>
<!--
* SPDX-FileCopyrightText: Copyright (c) 2025-2026 Max Trunnikov
* SPDX-License-Identifier: MIT
-->
<xsl:stylesheet xmlns:xsl="http://www.w3.org/1999/XSL/Transform" version="3.0">
  <xsl:import-schema>
    <xsl:key name="k" match="a" use="b"/>
  </xsl:import-schema>
  <xsl:template match="/">
    <xsl:sequence select="key('k', 'x')"/>
  </xsl:template>
</xsl:stylesheet>
