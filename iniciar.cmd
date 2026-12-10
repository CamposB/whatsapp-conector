@echo off
rem Abre o WhatsApp Conector (com o vigia que reinicia se cair).
rem Usado pelo atalho de inicializacao do Windows; tambem pode ser aberto com dois cliques.
title WhatsApp Conector
cd /d "%~dp0"
node src\supervisor.js
