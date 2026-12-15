<?xml version="1.0" encoding="UTF-8"?>
<!--
* SPDX-FileCopyrightText: Copyright (c) 2025-2026 Max Trunnikov
* SPDX-License-Identifier: MIT
-->
<html xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
  <body>
    <xsl:value-of select="if (/page/title) then /page/title else 'untitled'"/>
  </body>
</html>
