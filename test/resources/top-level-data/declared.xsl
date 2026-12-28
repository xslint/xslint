<?xml version="1.0" encoding="UTF-8"?>
<!--
* SPDX-FileCopyrightText: Copyright (c) 2025-2026 Max Trunnikov
* SPDX-License-Identifier: MIT
-->
<xsl:stylesheet xmlns:xsl="http://www.w3.org/1999/XSL/Transform" xmlns:xd="http://www.oxygenxml.com/ns/doc/xsl" version="3.0">
  <xd:doc>
    <xd:pre>
      <xsl:stylesheet version="3.0">
        <xsl:param name="heading"/>
      </xsl:stylesheet>
    </xd:pre>
  </xd:doc>
  <xsl:template match="/">
    <out title="{$heading}"/>
  </xsl:template>
</xsl:stylesheet>
