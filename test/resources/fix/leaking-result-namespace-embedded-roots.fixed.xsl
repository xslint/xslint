<?xml version="1.0" encoding="UTF-8"?>
<!--
* SPDX-FileCopyrightText: Copyright (c) 2025-2026 Max Trunnikov
* SPDX-License-Identifier: MIT
-->
<?xml-stylesheet type="text/xsl" href="#t"?>
<doc xmlns:xsl="http://www.w3.org/1999/XSL/Transform" xmlns:h="urn:h">
  <xsl:stylesheet xml:id="s" xmlns:q="urn:q" version="3.0" exclude-result-prefixes="h q">
    <xsl:template match="/">
      <out>
        <xsl:value-of select="count(//q:x)"/>
      </out>
    </xsl:template>
  </xsl:stylesheet>
  <xsl:stylesheet exclude-result-prefixes="h" xml:id="t" version="3.0">
    <xsl:template match="/">
      <other>
        <xsl:value-of select="count(//h:in)"/>
      </other>
    </xsl:template>
  </xsl:stylesheet>
</doc>
