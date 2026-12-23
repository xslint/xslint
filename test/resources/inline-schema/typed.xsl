<?xml version="1.0" encoding="UTF-8"?>
<!--
* SPDX-FileCopyrightText: Copyright (c) 2025-2026 Max Trunnikov
* SPDX-License-Identifier: MIT
-->
<xsl:stylesheet xmlns:xsl="http://www.w3.org/1999/XSL/Transform" xmlns:xs="http://www.w3.org/2001/XMLSchema" xmlns:my="urn:my" version="3.0">
  <xsl:import-schema>
    <xs:schema targetNamespace="urn:t">
      <xs:element name="root" type="my:code"/>
    </xs:schema>
  </xsl:import-schema>
  <xsl:template match="/">
    <xsl:sequence select="."/>
  </xsl:template>
</xsl:stylesheet>
