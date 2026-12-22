<?xml version="1.0" encoding="UTF-8"?>
<!--
* SPDX-FileCopyrightText: Copyright (c) 2025-2026 Max Trunnikov
* SPDX-License-Identifier: MIT
-->
<xsl:stylesheet xmlns:xsl="http://www.w3.org/1999/XSL/Transform" xmlns:doc="urn:doc" xmlns:xlink="http://www.w3.org/1999/xlink" version="3.0">
  <doc:code>
    <xsl:for-each select="1 to 5">
      <xsl:sort select="."/>
    </xsl:for-each>
  </doc:code>
  <doc:text xsl:expand-text="yes" href="{$base}">Loose {$text}<![CDATA[{$quoted}]]></doc:text>
  <doc:static xsl:use-when="$draft" xsl:version="3.0">
    <p xsl:use-when="$debug" title="{1 +}"/>
  </doc:static>
  <doc:held>
    <xsl:value-of version="two" select="$hidden"/>
    <xsl:value-of use-when="$overruled" _use-when="$trace" _select="{$field}" select="$plain"/>
    <xsl:value-of _select="$shadowed"/>
  </doc:held>
  <doc:link xlink:href="{$link}"/>
  <xsl:template match="/">
    <out/>
  </xsl:template>
</xsl:stylesheet>
