<?xml version="1.0" encoding="UTF-8"?>
<!--
* SPDX-FileCopyrightText: Copyright (c) 2025-2026 Max Trunnikov
* SPDX-License-Identifier: MIT
-->
<xsl:stylesheet xmlns:xsl="http://www.w3.org/1999/XSL/Transform" version="3.0">
  <xsl:template match="child::document-node()">
    <xsl:value-of select="count(child::attribute(id)), count(child::namespace-node())"/>
  </xsl:template>
  <xsl:template match="child::schema-attribute(id)"/>
</xsl:stylesheet>
