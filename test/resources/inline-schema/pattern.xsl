<?xml version="1.0" encoding="UTF-8"?>
<!--
* SPDX-FileCopyrightText: Copyright (c) 2025-2026 Max Trunnikov
* SPDX-License-Identifier: MIT
-->
<xsl:stylesheet xmlns:xsl="http://www.w3.org/1999/XSL/Transform" xmlns:xs="http://www.w3.org/2001/XMLSchema" version="3.0">
  <xsl:import-schema>
    <xs:schema targetNamespace="urn:t">
      <xs:simpleType name="code">
        <xs:restriction base="xs:string">
          <xs:pattern value="[0-9]{2,}"/>
        </xs:restriction>
      </xs:simpleType>
    </xs:schema>
  </xsl:import-schema>
  <xsl:template match="/">
    <out/>
  </xsl:template>
</xsl:stylesheet>
