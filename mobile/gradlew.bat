@echo off
setlocal
pushd "%~dp0"
if not defined JAVA_HOME for /d %%J in ("%ProgramFiles%\Android\openjdk\jdk-*") do if exist "%%~fJ\bin\java.exe" set "JAVA_HOME=%%~fJ"
if not defined JAVA_HOME if exist "%ProgramFiles%\Android\Android Studio\jbr\bin\java.exe" set "JAVA_HOME=%ProgramFiles%\Android\Android Studio\jbr"
if not defined ANDROID_HOME if exist "%ProgramFiles(x86)%\Android\android-sdk" set "ANDROID_HOME=%ProgramFiles(x86)%\Android\android-sdk"
set "JAVA_RUN=java.exe"
if defined JAVA_HOME set "JAVA_RUN=%JAVA_HOME%\bin\java.exe"
set "WRAPPER_JAR=gradle\wrapper\gradle-wrapper.jar"
rem Fetch the optional wrapper only for Gradle users. The offline runner needs no downloads.
powershell.exe -NoProfile -Command "$ErrorActionPreference='Stop'; $jar=$env:WRAPPER_JAR; if (!(Test-Path -LiteralPath $jar)) { Invoke-WebRequest -UseBasicParsing 'https://raw.githubusercontent.com/gradle/gradle/v8.9.0/gradle/wrapper/gradle-wrapper.jar' -OutFile $jar }; if ((Get-FileHash -LiteralPath $jar -Algorithm SHA256).Hash -ne '498495120a03b9a6ab5d155f5de3c8f0d986a449153702fb80fc80e134484f17') { throw 'Gradle wrapper checksum mismatch' }"
if errorlevel 1 (
    popd
    exit /b 1
)
"%JAVA_RUN%" -classpath "%WRAPPER_JAR%" org.gradle.wrapper.GradleWrapperMain %*
set "RC=%ERRORLEVEL%"
popd
exit /b %RC%
