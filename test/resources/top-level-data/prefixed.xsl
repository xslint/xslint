<?xml version="1.0" encoding="UTF-8"?>
<!--
* SPDX-FileCopyrightText: Copyright (c) 2025-2026 Max Trunnikov
* SPDX-License-Identifier: MIT
-->
<xsl:stylesheet xmlns:xsl="http://www.w3.org/1999/XSL/Transform" xmlns:xd="http://www.oxygenxml.com/ns/doc/xsl" xmlns:my="urn:my" xmlns:xs="http://www.w3.org/2001/XMLSchema" xmlns:h="urn:h" version="2.0">
  <my:types>
    <my:type name="xs:date"/>
  </my:types>
  <xd:doc>
    <xd:pre>
      <xsl:template match="/">
        <h:page/>
      </xsl:template>
    </xd:pre>
  </xd:doc>
  <xsl:template match="/">
    <xsl:value-of select="for $t in document('')/*/my:types/my:type return namespace-uri-from-QName(resolve-QName(string($t/@name), $t))"/>
  </xsl:template>
</xsl:stylesheet>
