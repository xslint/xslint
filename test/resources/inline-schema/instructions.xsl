<?xml version="1.0" encoding="UTF-8"?>
<!--
* SPDX-FileCopyrightText: Copyright (c) 2025-2026 Max Trunnikov
* SPDX-License-Identifier: MIT
-->
<xsl:stylesheet xmlns:xsl="http://www.w3.org/1999/XSL/Transform" xmlns:xs="http://www.w3.org/2001/XMLSchema" xmlns:my="urn:my" version="3.0" id="schema" exclude-result-prefixes="xs my">
  <xsl:output method="xml"/>
  <xsl:import-schema>
    <xs:schema targetNamespace="urn:my">
      <xs:annotation>
        <xs:appinfo>
          <xsl:call-template name="nowhere"/>
          <xsl:value-of select="$missing, key('absent', 'x'), my:gone()"/>
          <xsl:for-each select="a">
            <xsl:text/>
            <xsl:sort/>
          </xsl:for-each>
          <xsl:when test="1"/>
        </xs:appinfo>
      </xs:annotation>
      <xs:element name="root"/>
    </xs:schema>
  </xsl:import-schema>
  <xsl:function name="my:here">
    <xsl:sequence select="1"/>
  </xsl:function>
  <xsl:template match="/">
    <done>
      <xsl:value-of select="my:here()"/>
    </done>
  </xsl:template>
</xsl:stylesheet>
