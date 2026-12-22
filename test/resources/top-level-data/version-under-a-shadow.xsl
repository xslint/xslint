<?xml version="1.0" encoding="UTF-8"?>
<!--
* SPDX-FileCopyrightText: Copyright (c) 2025-2026 Max Trunnikov
* SPDX-License-Identifier: MIT
-->
<xsl:stylesheet xmlns:xsl="http://www.w3.org/1999/XSL/Transform" xmlns:doc="urn:doc" version="3.0" exclude-result-prefixes="doc">
  <xsl:output method="xml"/>
  <doc:example>
    <xsl:value-of version="two" _version="2.0" select="."/>
  </doc:example>
  <xsl:template match="/">
    <done/>
  </xsl:template>
</xsl:stylesheet>
