# Copper on Windows

For 64-bit Windows 11 on an Intel or AMD processor. There is no installer: Copper runs from its folder.

## Install

1. Unzip `Copper-<version>-win-x64.zip` somewhere permanent, such as `C:\Copper`. Do not run Copper from inside the zip.
2. Open `Copper.exe` in the unzipped folder. It is not signed, so Windows may show a warning. Choose **More info**, then **Run anyway**.
3. On the Home page, press **Install recommended**. This installs Git if it is missing. Claude Code is optional and has its own button.

To start it faster next time, right-click `Copper.exe` and pin it or make a shortcut.

## Update

Copper looks for a new version once a day, downloads it and tells you. To look right away, open the settings menu (the gear) and choose **Check for Updates**. The window shows what is new and installs it with one button. Only the files of Copper itself are replaced.

By hand, or from a version before 0.5.0:

1. Close Copper and delete the old `Copper` folder.
2. Unzip the new version in the same place.

Settings and Python environments are kept, because they are in `%USERPROFILE%\.copper`.

## Uninstall

1. Close Copper and delete its folder.
2. To remove everything, also delete `%USERPROFILE%\.copper`. **This deletes your settings, shared Python environments, board backups and the Claude Code chat.**

## If something goes wrong

- Open **View > Output** and choose **Copper** to see messages.
- To reset the app, close it and delete `%USERPROFILE%\.copper\ide`. This also removes the Claude Code chat, which you can install again on the Home page.
