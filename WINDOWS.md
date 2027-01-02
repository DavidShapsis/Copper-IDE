# Copper on Windows

For 64-bit Windows 11 on an Intel or AMD processor.

## Which file?

There are two downloads. Both hold exactly the same Copper, and both update themselves.

| | `Copper-<version>-win-x64-setup.exe` | `Copper-<version>-win-x64.zip` |
| --- | --- | --- |
| Best for | Most people | A USB stick, a folder of your choice, or a computer where you cannot run installers |
| Download | About 260 MB | About 370 MB |
| How it works | Double-click it, and it installs Copper | Unzip it and open `Copper.exe` yourself |
| Start menu | Yes, and a desktop icon if you want | No, you can pin it yourself |
| Uninstall | In the Windows settings, under **Apps** | Delete the folder |
| Administrator needed | No | No |

On the download page, GitHub also lists **Source code (zip)**. That is only the code for developers, not the app.

## Install with Setup

1. Open `Copper-<version>-win-x64-setup.exe`. It is not signed, so Windows may show a warning. Choose **More info**, then **Run anyway**.
2. Choose **Install**. Copper goes into `%LOCALAPPDATA%\Programs\Copper`, only for you. Unpacking takes about a minute.
3. On the Home page of Copper, press **Install recommended**. This installs Git if it is missing. Claude Code is optional and has its own button.

If you used the zip before, close that Copper and delete its folder afterward. Your settings stay.

If Windows blocks Setup without the choice **Run anyway**, Smart App Control is probably on. It can block every program that is not signed, including the one in the zip.

## Install from the zip

1. Unzip `Copper-<version>-win-x64.zip` somewhere permanent, such as `C:\Copper`. Do not run Copper from inside the zip.
2. Open `Copper.exe` in the unzipped folder. Windows may show the same warning.
3. On the Home page, press **Install recommended**.

To start it faster next time, right-click `Copper.exe` and pin it or make a shortcut.

## Update

Copper looks for a new version once a day, downloads it and tells you. To look right away, open the settings menu (the gear) and choose **Check for Updates**. The window shows what is new and installs it with one button. Only the files of Copper itself are replaced.

By hand, or from a version before 0.5.0:

- With Setup: close Copper and open the new Setup. It replaces the old version.
- With the zip: close Copper, delete the old `Copper` folder and unzip the new version in the same place.

Settings and Python environments are kept, because they are in `%USERPROFILE%\.copper`.

## Uninstall

1. Close Copper. With Setup, open the Windows settings, choose **Apps > Installed apps**, find Copper and choose **Uninstall**. With the zip, delete its folder.
2. Both keep your settings. To remove everything, also delete `%USERPROFILE%\.copper`. **This deletes your settings, shared Python environments, board backups and the Claude Code chat.**

## If something goes wrong

- Open **View > Output** and choose **Copper** to see messages.
- To reset the app, close it and delete `%USERPROFILE%\.copper\ide`. This also removes the Claude Code chat, which you can install again on the Home page.
