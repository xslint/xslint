<?xml version="1.0" encoding="UTF-8"?>
<!--
* SPDX-FileCopyrightText: Copyright (c) 2025-2026 Max Trunnikov
* SPDX-License-Identifier: MIT
-->
<xsl:stylesheet xmlns:xsl="http://www.w3.org/1999/XSL/Transform" xmlns:xd="http://www.oxygenxml.com/ns/doc/xsl" xmlns:doc="urn:doc" xmlns:my="urn:my" version="3.0" id="static" exclude-result-prefixes="xd doc my">
  <xsl:output method="xml"/>
  <xd:doc>
    <xd:pre>
      <xsl:function name="my:twice" use-when="true()">
        <xsl:param name="number"/>
        <xsl:sequence select="$number * 2"/>
      </xsl:function>
    </xd:pre>
  </xd:doc>
  <doc:example>
    <xsl:template name="greeting" use-when="true()">
      <xsl:param name="who" use-when="true()"/>
    </xsl:template>
    <xsl:import href="lib.xsl" use-when="true()"/>
    <xsl:variable name="shown" select="1" use-when="true()"/>
    <xsl:transform version="2.0"/>
  </doc:example>
  <xd:doc>
    <xd:pre>
      <xsl:stylesheet version="3.0">
        <xsl:template match="/">
          <out/>
        </xsl:template>
      </xsl:stylesheet>
    </xd:pre>
  </xd:doc>
  <xsl:template match="/">
    <done/>
  </xsl:template>
</xsl:stylesheet>
