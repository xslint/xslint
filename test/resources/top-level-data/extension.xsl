<?xml version="1.0" encoding="UTF-8"?>
<!--
* SPDX-FileCopyrightText: Copyright (c) 2025-2026 Max Trunnikov
* SPDX-License-Identifier: MIT
-->
<xsl:stylesheet xmlns:xsl="http://www.w3.org/1999/XSL/Transform" xmlns:func="http://exslt.org/functions" xmlns:my="urn:my" version="1.0" extension-element-prefixes="func">
  <func:function name="my:double">
    <xsl:param name="number"/>
    <func:result select="$number * 2"/>
  </func:function>
  <xsl:template match="/">
    <out/>
  </xsl:template>
</xsl:stylesheet>
