<?xml version="1.0" encoding="UTF-8"?>
<!--
* SPDX-FileCopyrightText: Copyright (c) 2025-2026 Max Trunnikov
* SPDX-License-Identifier: MIT
-->
<?xml-stylesheet type="text/xsl" href="#s"?>
<doc xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
  <xsl:stylesheet xml:id="s" xmlns:z="urn:z" version="3.0">
    <xsl:template match="/">
      <xsl:value-of select="1"/>
    </xsl:template>
  </xsl:stylesheet>
  <xsl:stylesheet xml:id="t" version="3.0">
    <xsl:template match="/">
      <other/>
    </xsl:template>
  </xsl:stylesheet>
</doc>
