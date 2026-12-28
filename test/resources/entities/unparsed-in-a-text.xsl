<?xml version="1.0" encoding="UTF-8"?>
<!--
* SPDX-FileCopyrightText: Copyright (c) 2025-2026 Max Trunnikov
* SPDX-License-Identifier: MIT
-->
<!DOCTYPE xsl:stylesheet [
<!NOTATION text SYSTEM "text/plain">
<!ENTITY sum SYSTEM "seven.ent" NDATA text>
]>
<xsl:stylesheet xmlns:xsl="http://www.w3.org/1999/XSL/Transform" version="1.0">
  <xsl:output encoding="UTF-8" method="text"/>
  <xsl:template match="/">
    <xsl:text>[&sum;]</xsl:text>
  </xsl:template>
</xsl:stylesheet>
