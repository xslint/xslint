<?xml version="1.0" encoding="UTF-8"?>
<!--
* SPDX-FileCopyrightText: Copyright (c) 2025-2026 Max Trunnikov
* SPDX-License-Identifier: MIT
-->
<xsl:stylesheet xmlns:xsl="http://www.w3.org/1999/XSL/Transform" xmlns:my="urn:my" version="3.0">
  <xsl:import-schema>
    <xsl:function name="my:double"/>
  </xsl:import-schema>
  <xsl:template match="/">
    <xsl:sequence select="1"/>
  </xsl:template>
</xsl:stylesheet>
