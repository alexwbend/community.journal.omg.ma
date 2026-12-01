<?xml version="1.0" encoding="UTF-8"?>
<!--
  Akoma Ntoso 3.0 → HTML, for display with Laws.Africa's <la-akoma-ntoso> (@lawsafrica/law-widgets).

  Follows the Laws.Africa convention the widget styles are written for: every AKN element becomes an HTML
  element with the class akn-{name}, and keeps its attributes as data-{name}; eId is also the id, so
  references and the table of contents can link to it. Metadata is not rendered.

  Extensions in the journal namespace (https://journal.omg.ma/ns/akn): journal:page, the gazette page a
  paragraph starts on, becomes data-page, and a page marker is set where the page changes.

  XSLT 1.0, run with libxslt (render.ts).
-->
<xsl:stylesheet version="1.0"
  xmlns:xsl="http://www.w3.org/1999/XSL/Transform"
  xmlns:a="http://docs.oasis-open.org/legaldocml/ns/akn/3.0"
  xmlns:journal="https://journal.omg.ma/ns/akn"
  exclude-result-prefixes="a journal">

  <xsl:output method="html" encoding="UTF-8" indent="no"/>

  <!-- Language and direction of the rendered document. -->
  <xsl:param name="lang" select="'ar'"/>
  <xsl:param name="dir" select="'rtl'"/>

  <!-- AKN elements rendered as inline (span); all others are blocks (div). -->
  <xsl:variable name="inline" select="' a abbr affectedDocument b br concept date def docAuthority docCommittee docDate docIntroducer docJurisdiction docNumber docProponent docPurpose docStage docStatus docTitle docType entity event eol eop fillIn from i img inline legislature location marker mmod mref noteRef num object opinion organization party person placeholder process quantity quotedText recordedTime ref rmod role rref session shortTitle signature span sub sup term time u vote '"/>

  <!-- Document -->

  <xsl:template match="/a:akomaNtoso">
    <div class="akn-akomaNtoso" lang="{$lang}" dir="{$dir}">
      <xsl:apply-templates/>
    </div>
  </xsl:template>

  <!-- Metadata is not rendered. -->
  <xsl:template match="a:meta"/>

  <!-- Generic element: akn-{name}, attributes kept. -->
  <xsl:template match="a:*">
    <xsl:variable name="tag">
      <xsl:choose>
        <xsl:when test="contains($inline, concat(' ', local-name(), ' '))">span</xsl:when>
        <xsl:otherwise>div</xsl:otherwise>
      </xsl:choose>
    </xsl:variable>
    <xsl:element name="{$tag}">
      <xsl:call-template name="attributes"/>
      <xsl:apply-templates/>
    </xsl:element>
  </xsl:template>

  <!-- Each document of a collection is a section. -->
  <xsl:template match="a:component">
    <section>
      <xsl:call-template name="attributes"/>
      <xsl:apply-templates/>
    </section>
  </xsl:template>

  <xsl:template match="a:longTitle">
    <h2>
      <xsl:call-template name="attributes"/>
      <xsl:apply-templates/>
    </h2>
  </xsl:template>

  <xsl:template match="a:longTitle/a:p">
    <span>
      <xsl:call-template name="attributes"/>
      <xsl:apply-templates/>
    </span>
  </xsl:template>

  <!-- Paragraphs, with a page marker where the gazette page changes. -->
  <xsl:template match="a:p">
    <xsl:variable name="previous" select="preceding::a:p[@journal:page][1]/@journal:page"/>
    <xsl:if test="@journal:page and (not($previous) or $previous != @journal:page)">
      <span class="journal-page" data-page="{@journal:page}" id="page-{@journal:page}-{generate-id()}">
        <xsl:value-of select="@journal:page"/>
      </span>
    </xsl:if>
    <p>
      <xsl:call-template name="attributes"/>
      <xsl:apply-templates/>
    </p>
  </xsl:template>

  <!-- The issue's index. -->
  <xsl:template match="a:toc">
    <nav>
      <xsl:call-template name="attributes"/>
      <ol>
        <xsl:apply-templates/>
      </ol>
    </nav>
  </xsl:template>

  <xsl:template match="a:tocItem">
    <li>
      <xsl:call-template name="attributes"/>
      <a href="{@href}">
        <xsl:apply-templates/>
      </a>
    </li>
  </xsl:template>

  <!-- References link to their target. -->
  <xsl:template match="a:ref | a:a">
    <a href="{@href}">
      <xsl:call-template name="attributes"/>
      <xsl:apply-templates/>
    </a>
  </xsl:template>

  <!-- Elements HTML has as such. -->
  <xsl:template match="a:b | a:i | a:u | a:sub | a:sup | a:br | a:table | a:tr | a:th | a:td | a:ul | a:ol | a:li">
    <xsl:element name="{local-name()}">
      <xsl:call-template name="attributes"/>
      <xsl:apply-templates/>
    </xsl:element>
  </xsl:template>

  <xsl:template match="a:img">
    <img src="{@src}" alt="{@alt}">
      <xsl:call-template name="attributes"/>
    </img>
  </xsl:template>

  <!-- Attributes: class akn-{name} (plus the element's own classes), eId as id, the others as data-*. -->
  <xsl:template name="attributes">
    <xsl:attribute name="class">
      <xsl:value-of select="concat('akn-', local-name())"/>
      <xsl:if test="@class">
        <xsl:value-of select="concat(' ', @class)"/>
      </xsl:if>
    </xsl:attribute>
    <xsl:if test="@eId">
      <xsl:attribute name="id">
        <xsl:value-of select="@eId"/>
      </xsl:attribute>
    </xsl:if>
    <xsl:for-each select="@*[local-name() != 'class']">
      <xsl:attribute name="{concat('data-', local-name())}">
        <xsl:value-of select="."/>
      </xsl:attribute>
    </xsl:for-each>
  </xsl:template>

</xsl:stylesheet>
