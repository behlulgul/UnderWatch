#define AppVersion GetEnv("UNDERWATCH_VERSION")
#if AppVersion == ""
  #error UNDERWATCH_VERSION must be set
#endif

[Setup]
AppId={{1FE24124-43F7-4DBB-B717-34394754A419}
AppName=UnderWatch
AppVersion={#AppVersion}
AppPublisher=UnderWatch
AppPublisherURL=https://github.com/behlulgul/UnderWatch
DefaultDirName={localappdata}\Programs\UnderWatch
DefaultGroupName=UnderWatch
PrivilegesRequired=lowest
OutputDir=release
OutputBaseFilename=UnderWatch-Setup
SetupIconFile=assets\logo.ico
UninstallDisplayIcon={app}\UnderWatch.exe
Compression=lzma2
SolidCompression=yes
WizardStyle=modern
CloseApplications=yes

[Files]
Source: "release\UnderWatch.exe"; DestDir: "{app}"; Flags: ignoreversion

[Icons]
Name: "{autoprograms}\UnderWatch"; Filename: "{app}\UnderWatch.exe"
Name: "{autodesktop}\UnderWatch"; Filename: "{app}\UnderWatch.exe"; Tasks: desktopicon

[Tasks]
Name: "desktopicon"; Description: "Create a desktop shortcut"; Flags: unchecked

[Run]
Filename: "{app}\UnderWatch.exe"; Description: "Launch UnderWatch"; Flags: nowait postinstall skipifsilent
