<?xml version="1.0" encoding="UTF-8"?>
<!--
* SPDX-FileCopyrightText: Copyright (c) 2025-2026 Max Trunnikov
* SPDX-License-Identifier: MIT
-->
<xsl:stylesheet xmlns:xsl="http://www.w3.org/1999/XSL/Transform" xmlns:r="urn:r" xmlns:xs="http://www.w3.org/2001/XMLSchema" xmlns:unused="urn:unused" version="3.0">
  <xsl:import-schema use-when="false()">
    <xs:schema targetNamespace="urn:t"/>
  </xsl:import-schema>
  <xsl:template match="/" use-when="false()">
    <r:out/>
  </xsl:template>
  <xsl:template match="/">
    <xsl:sequence select="1"/>
  </xsl:template>
</xsl:stylesheet>
