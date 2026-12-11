#Requires AutoHotkey v2.0
#SingleInstance Force

^!+F6::FocusOrLaunch("Bitwarden.exe", EnvGet("LOCALAPPDATA") "\Programs\Bitwarden\Bitwarden.exe")
^!+F7::FocusOrLaunch("glide.exe", A_ProgramFiles "\Glide Browser\glide.exe")
^!+F8::FocusOrLaunch("herdr-app.exe", EnvGet("LOCALAPPDATA") "\Programs\herdr-app\herdr-app.exe")
^!+F9::FocusOrLaunch("WindowsTerminal.exe", "wt.exe")

FocusOrLaunch(exe, path) {
    if hwnd := WinExist("ahk_exe " exe)
        WinActivate(hwnd)
    else
        Run('"' path '"')
}
