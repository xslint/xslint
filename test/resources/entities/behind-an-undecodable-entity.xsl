<?xml version="1.0" encoding="UTF-8"?>
<!--
* SPDX-FileCopyrightText: Copyright (c) 2025-2026 Max Trunnikov
* SPDX-License-Identifier: MIT
-->
<!DOCTYPE xsl:stylesheet [
<!ENTITY % undecodable SYSTEM "undecodable.ent">
%undecodable;
]>
<xsl:stylesheet xmlns:xsl="http://www.w3.org/1999/XSL/Transform" version="1.0" id="entities">
  <xsl:template match="gamma">
    <xsl:value-of select="child::alpha"/>
  </xsl:template>
</xsl:stylesheet>
