@echo off
setlocal
if exist "%~dp0.tools\cargo\bin\cargo.exe" (
  set "RUSTUP_HOME=%~dp0.tools\rustup"
  set "CARGO_HOME=%~dp0.tools\cargo"
  set "PATH=%~dp0.tools\cargo\bin;%PATH%"
)
if exist "%ProgramFiles(x86)%\Microsoft Visual Studio\2022\BuildTools\VC\Auxiliary\Build\vcvars64.bat" call "%ProgramFiles(x86)%\Microsoft Visual Studio\2022\BuildTools\VC\Auxiliary\Build\vcvars64.bat"
if "%~1"=="tauri" goto tauri
cd /d "%~dp0src-tauri"
cargo %*
exit /b %errorlevel%

:tauri
cd /d "%~dp0"
set "PATH=%~dp0node_modules\.bin;%PATH%"
call %*
