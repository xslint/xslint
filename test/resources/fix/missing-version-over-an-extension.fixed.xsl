<?xml version="1.0" encoding="UTF-8"?>
<!--
* SPDX-FileCopyrightText: Copyright (c) 2025-2026 Max Trunnikov
* SPDX-License-Identifier: MIT
-->
<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform" xmlns:exsl="http://exslt.org/common" xmlns:my="urn:my" xmlns:data="urn:data" extension-element-prefixes="my" exclude-result-prefixes="exsl data">
  <data:labels>
    <data:label>items</data:label>
  </data:labels>
  <xsl:template match="/" data:note="kept">
    <my:report>
      <xsl:fallback>
        <xsl:value-of select="exsl:object-type(//item)"/>
      </xsl:fallback>
    </my:report>
  </xsl:template>
</xsl:stylesheet>
