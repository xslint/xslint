<?xml version="1.0" encoding="UTF-8"?>
<!--
* SPDX-FileCopyrightText: Copyright (c) 2025-2026 Max Trunnikov
* SPDX-License-Identifier: MIT
-->
<!DOCTYPE xsl:stylesheet [
<!ENTITY % db:zero "<!ENTITY zero '0'>">
%db:zero;
<!ENTITY % chosen SYSTEM "chosen.ent">
%chosen;
<!ENTITY sum "7 +">
]>
<xsl:stylesheet xmlns:xsl="http://www.w3.org/1999/XSL/Transform" version="1.0" id="entities">
  <xsl:output encoding="UTF-8" method="text"/>
  <xsl:template match="/">
    <xsl:value-of select="&sum;"/>
  </xsl:template>
</xsl:stylesheet>
