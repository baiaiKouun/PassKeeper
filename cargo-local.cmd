@echo off
setlocal
if exist "%~dp0.tools\cargo\bin\cargo.exe" (
  set "RUSTUP_HOME=%~dp0.tools\rustup"
  set "CARGO_HOME=%~dp0.tools\cargo"
  set "PATH=%~dp0.tools\cargo\bin;%PATH%"
)
if exist "%ProgramFiles(x86)%\Microsoft Visual Studio\2022\BuildTools\VC\Auxiliary\Build\vcvars64.bat" call "%ProgramFiles(x86)%\Microsoft Visual Studio\2022\BuildTools\VC\Auxiliary\Build\vcvars64.bat"
cd /d "%~dp0src-tauri"
cargo %*
