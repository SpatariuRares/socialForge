@echo off
rem Start Studio on Windows: double-click this file, or run start.cmd (needs Node.js 22.12 or later and "npm ci" once).
node "%~dp0scripts\start.mjs" %*
if errorlevel 1 pause
