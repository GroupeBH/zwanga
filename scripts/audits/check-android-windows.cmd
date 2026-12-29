@echo off
setlocal EnableExtensions DisableDelayedExpansion
cd /d "%~dp0..\.." || exit /b 1

rem Hermes is built on the host too. Initialize MSVC only in this child shell.
if defined INCLUDE if defined LIB if defined VCToolsInstallDir if /i "%VSCMD_ARG_TGT_ARCH%"=="x64" goto :tools
set "locator=%ProgramFiles(x86)%\Microsoft Visual Studio\Installer\vswhere.exe"
if not exist "%locator%" goto :missing
set "vsroot="
for /f "usebackq delims=" %%I in (`"%locator%" -latest -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath`) do set "vsroot=%%I"
if not defined vsroot goto :missing
call "%vsroot%\VC\Auxiliary\Build\vcvars64.bat" >nul || goto :missing

:tools
for %%I in (nmake.exe cl.exe rc.exe) do where %%I >nul 2>&1 || goto :missing
node scripts\patch-react-native-hermes-tarball.cjs || exit /b 1
set "EXPO_NO_DOTENV=1"
set "EXPO_OFFLINE=1"
set "EXPO_NO_TELEMETRY=1"
set "CI=1"
set "NODE_ENV=production"
set "EXPO_PUBLIC_ENV=production"
set "EXPO_PUBLIC_API_URL=https://example.invalid"
echo [android-local] Verification locale uniquement. Ne pas publier ce paquet.
cd android || exit /b 1
rem --offline does not stop gradlew from downloading Gradle itself.
if not defined GRADLE_USER_HOME set "GRADLE_USER_HOME=%USERPROFILE%\.gradle"
set "dist="
for /f "tokens=2 delims==" %%I in ('findstr /b "distributionUrl=" gradle\wrapper\gradle-wrapper.properties') do set "dist=%%~nI"
if not defined dist goto :nocache
set "gradlebin="
for /d %%I in ("%GRADLE_USER_HOME%\wrapper\dists\%dist%\*") do if exist "%%I\%dist%.zip.ok" if exist "%%I\%dist:~0,-4%\bin\gradle.bat" set "gradlebin=%%I\%dist:~0,-4%\bin\gradle.bat"
if not defined gradlebin goto :nocache
call "%gradlebin%" --offline --no-daemon --max-workers=1 --console=plain -I ..\scripts\audits\android-cached-plugin.init.gradle :app:bundleRelease
exit /b %errorlevel%

:nocache
echo [android-local] Distribution Gradle du projet introuvable dans le cache local. 1>&2
exit /b 1

:missing
echo [android-local] Installer les outils Visual C++ x64 et le SDK Windows pour compiler Hermes. 1>&2
exit /b 1
