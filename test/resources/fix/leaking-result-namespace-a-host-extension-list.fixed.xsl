<?xml version="1.0" encoding="UTF-8"?>
<!--
* SPDX-FileCopyrightText: Copyright (c) 2025-2026 Max Trunnikov
* SPDX-License-Identifier: MIT
-->
<?xml-stylesheet type="text/xsl" href="#s"?>
<doc xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
  <wrap xsl:extension-element-prefixes="#default">
    <xsl:stylesheet exclude-result-prefixes="q" xmlns:q="urn:q" xml:id="s" version="3.0">
      <xsl:template match="/">
        <out>
          <xsl:value-of select="count(//q:x)"/>
        </out>
      </xsl:template>
    </xsl:stylesheet>
  </wrap>
</doc>
