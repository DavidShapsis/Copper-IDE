# Changes

## 0.6.1

- **New: a Setup for Windows.** It installs Copper without an administrator, with a Start menu entry, and it can be uninstalled in the Windows settings. The zip is still there. The guide for Windows explains the difference.
- **Smaller downloads.** Nothing is missing. The C++ helper came with data that only its own developers need, and on the Mac also with a copy for Intel Macs.
- **New: sync a folder with a board, and a switch for sync on save** (from 0.6.0, which was not released on its own). It works with a Pico, ESP32 or SAMD21, in both directions, and shows first what it would do.
- **Fixed:** Stop, pressed in the moment a program starts on a board, could leave Copper waiting for the board.

| System | Processor | File | Guide |
| --- | --- | --- | --- |
| Windows 11 (64-bit) | Intel or AMD | `win-x64-setup.exe`, or `win-x64.zip` without an installer | [WINDOWS.md](https://github.com/DavidShapsis/Copper-IDE/blob/main/WINDOWS.md) |
| macOS | Apple silicon (M1 or newer) | `mac-arm64.dmg` | [MACOS.md](https://github.com/DavidShapsis/Copper-IDE/blob/main/MACOS.md) |
| Debian, Ubuntu or a Chromebook | Intel or AMD | `linux-x64.deb` | [LINUX.md](https://github.com/DavidShapsis/Copper-IDE/blob/main/LINUX.md) |
| Raspberry Pi OS, or an ARM Chromebook | ARM, 64-bit | `linux-arm64.deb` | [LINUX.md](https://github.com/DavidShapsis/Copper-IDE/blob/main/LINUX.md) |

## 0.6.0

- **New: sync a folder with a board.** The sync button next to a connected Pico, ESP32 or SAMD21 shows what is different, and then sends only what changed. It also works from the board to your folder. Files that are only on the board stay, unless you tick them.
- Copper remembers the last sync. A file that was edited on the board is marked and not overwritten, unless you tick it.
- A program that runs on the board is stopped after asking, and started again when the sync is done.
- **New: a switch for sync on save** below each connected board. It is no longer a beta feature there. Save while a program runs, and the file is sent when it stops.
- **Fixed:** Stop, pressed in the moment a program starts on a board, could leave Copper waiting for the board.

## 0.5.9

- **The buttons above a file** have more space and are in groups: run and debug, this file, and Copilot and Claude.
- **The wiring button** has a clearer icon: a plug with a cable.
- **The icons at the left and the Copper logo** are bigger.
- **The bottom bar** has groups at the right: Claude and Copilot, then Python, then notifications.

## 0.5.8

- **New: explain and edit selected code.** Select code, and two small buttons appear next to it. The question mark explains it in a few short points. With the pencil, you say in a sentence what should change.
- **New: fix an error.** When a Python program stops with an error, **Fix with Copilot** or **Fix with Claude** proposes a change. The light bulb at a red line offers it too. Afterward, one button saves the file and runs it again.
- These need Copilot switched on or Claude signed in. You see every change before it goes into the file.
- **New: wiring from your code.** The circuit board button above a file that uses pins shows what to connect to each pin of a Pico, a Raspberry Pi and other boards. It follows while you type and uses no AI.
- **New: Left to do** (from 0.5.7, which was not released on its own). The checklist button above a code file lists what still has to be coded, and **Fix one by one** proposes the changes.
- **Fixed:** on a busy computer, Copper could think that you were signed out of Claude.

## 0.5.7

- **New: Left to do.** The checklist button above a code file shows what still has to be coded in it. Copilot or Claude reads the file, its comments and its empty functions. **Fix one by one** then proposes the changes, and you apply or skip each one. The button is there when Copilot is switched on or Claude is signed in. With both, you choose.

## 0.5.6

- **Claude Code** no longer adds a column at the right for its icon. The button next to Run has its logo instead.

## 0.5.5

- **New:** Copper counts how many people use it, anonymously, and says so when it does. Once a day it downloads a tiny file from GitHub, which counts the downloads. Choose **Hide Forever** or **Opt Out** in the message. [How it works](https://github.com/DavidShapsis/Copper-IDE#counting-users).
- **Fixed:** running a file again showed the message "Error killing task".

## 0.5.4

- **New:** sign in to Claude and GitHub from the account button at the top right. Accounts that are signed in, including Copilot, are listed there, with **Sign Out**. The chat and the terminal version of Claude Code use the same sign-in.
- **Fixed:** the account button said that you were not signed in, even with Claude or Copilot signed in.
- **Fixed:** a sign-in to Copilot could be forgotten when you closed Copper within a minute.
- **Fixed:** the update window gave up when the connection dropped once. Now it tries again.
- The arrow that opens the minimized panel stays at the right, where the arrow to minimize it was.

## 0.5.3

- **New:** the Claude Code chat, beside your code. Press **Install** on the Home page and sign in. It is Anthropic's own extension, downloaded from Open VSX (about 180 MB). It needs a paid Claude plan or a Console account. If it does not work on a computer, Copper offers the terminal version.
- **Ask Claude** for a commit message works with the chat too. Before, it needed the terminal version.
- Files that you open while the chat is selected go next to the code, not on top of the chat.
- **New:** a **Copilot** switch at the bottom right. Off means that nothing goes to GitHub Copilot, and you stay signed in. The sparkle next to it still turns all suggestions off and on.

## 0.5.2

**Boards**
- **New:** install libraries on a MicroPython board, from MicroPython's own list, 20 popular extra ones such as BNO055, MPU6050 and LCD displays, or a link. The board needs no Wi-Fi.
- **New:** when a program needs a library that the board does not have, Copper offers to install it, or to copy your own file.
- **New:** Find I2C Devices shows which devices answer, on which pins, and what they may be.
- **New:** when a Python program stops with an error, on a board or on this computer, Copper says in plain words what it means.

**Code and Git**
- **New:** GitHub Copilot, for those who sign in to it. Its gray suggestions can complete whole functions. It is free for verified students. Without a sign-in, suggestions work as before, on your computer only.
- The sparkle at the bottom right turns all code suggestions off and on.
- **New:** before a commit or push, Copper looks for passwords and keys, and goes on only if you allow it. A commit from a terminal is not stopped, but Copper warns about it.
- The outline is now a button next to the run button. Its empty column on the right is gone.

| System | Processor | File | Guide |
| --- | --- | --- | --- |
| Windows 11 (64-bit) | Intel or AMD | `win-x64.zip` | [WINDOWS.md](https://github.com/DavidShapsis/Copper-IDE/blob/main/WINDOWS.md) |
| macOS | Apple silicon (M1 or newer) | `mac-arm64.dmg` | [MACOS.md](https://github.com/DavidShapsis/Copper-IDE/blob/main/MACOS.md) |
| Debian, Ubuntu or a Chromebook | Intel or AMD | `linux-x64.deb` | [LINUX.md](https://github.com/DavidShapsis/Copper-IDE/blob/main/LINUX.md) |
| Raspberry Pi OS, or an ARM Chromebook | ARM, 64-bit | `linux-arm64.deb` | [LINUX.md](https://github.com/DavidShapsis/Copper-IDE/blob/main/LINUX.md) |

## 0.5.1

- **New:** a window for updates. It shows the new version, what changed and the size, and one button downloads it, installs it and restarts Copper.
- The window also has the setting for new versions: download by itself, only tell me, or never look.
- Where Linux does not ask for a password, such as on a Chromebook, the update installs without a terminal.

| System | Processor | File | Guide |
| --- | --- | --- | --- |
| Windows 11 (64-bit) | Intel or AMD | `win-x64.zip` | [WINDOWS.md](https://github.com/DavidShapsis/Copper-IDE/blob/main/WINDOWS.md) |
| macOS | Apple silicon (M1 or newer) | `mac-arm64.dmg` | [MACOS.md](https://github.com/DavidShapsis/Copper-IDE/blob/main/MACOS.md) |
| Debian, Ubuntu or a Chromebook | Intel or AMD | `linux-x64.deb` | [LINUX.md](https://github.com/DavidShapsis/Copper-IDE/blob/main/LINUX.md) |
| Raspberry Pi OS, or an ARM Chromebook | ARM, 64-bit | `linux-arm64.deb` | [LINUX.md](https://github.com/DavidShapsis/Copper-IDE/blob/main/LINUX.md) |

## 0.5.0

- **New:** Copper updates itself. Once a day it looks for a new version on GitHub, downloads it in the background and asks when to restart.
- **New:** **Check for Updates** in the settings menu (the gear), in File > Preferences and in Tools.
- The setting `copper.updates` can turn the download or the daily check off.
- **Fixed:** on Chromebooks, Copper could start without ever showing its window. It now uses X11 there.
- Older versions cannot do this yet, so 0.5.0 itself has to be installed by hand.

| System | Processor | File | Guide |
| --- | --- | --- | --- |
| Windows 11 (64-bit) | Intel or AMD | `win-x64.zip` | [WINDOWS.md](https://github.com/DavidShapsis/Copper-IDE/blob/main/WINDOWS.md) |
| macOS | Apple silicon (M1 or newer) | `mac-arm64.dmg` | [MACOS.md](https://github.com/DavidShapsis/Copper-IDE/blob/main/MACOS.md) |
| Debian, Ubuntu or a Chromebook | Intel or AMD | `linux-x64.deb` | [LINUX.md](https://github.com/DavidShapsis/Copper-IDE/blob/main/LINUX.md) |
| Raspberry Pi OS, or an ARM Chromebook | ARM, 64-bit | `linux-arm64.deb` | [LINUX.md](https://github.com/DavidShapsis/Copper-IDE/blob/main/LINUX.md) |

## 0.4.9

- **New:** a version for the Raspberry Pi 4 and 5 and for ARM Chromebooks. It needs a 64-bit system.
- **Fixed:** on some Linux systems, debugging C++ did not start when the folder name had a space in it.

| System | Processor | File | Guide |
| --- | --- | --- | --- |
| Windows 11 (64-bit) | Intel or AMD | `win-x64.zip` | [WINDOWS.md](https://github.com/DavidShapsis/Copper-IDE/blob/main/WINDOWS.md) |
| macOS | Apple silicon (M1 or newer) | `mac-arm64.dmg` | [MACOS.md](https://github.com/DavidShapsis/Copper-IDE/blob/main/MACOS.md) |
| Debian, Ubuntu or a Chromebook | Intel or AMD | `linux-x64.deb` | [LINUX.md](https://github.com/DavidShapsis/Copper-IDE/blob/main/LINUX.md) |
| Raspberry Pi OS, or an ARM Chromebook | ARM, 64-bit | `linux-arm64.deb` | [LINUX.md](https://github.com/DavidShapsis/Copper-IDE/blob/main/LINUX.md) |

## 0.4.8

- **New:** a version for Macs with Apple silicon.
- The version is shown in the bottom left corner. Click it to see all releases.
- Linux shows the full loading screen.
- Settings and accounts moved to the top right on Windows and Linux.
- The terminal panel can be minimized to a strip. Everything in it keeps running.
- **Fixed:** the window could freeze while debugging C++, and variables were listed twice.
- The bottom bar is shorter. File encoding, indentation and line endings are in the settings menu.

| Computer | File | Guide |
| --- | --- | --- |
| Windows 11 (64-bit) | `win-x64.zip` | [WINDOWS.md](https://github.com/DavidShapsis/Copper-IDE/blob/main/WINDOWS.md) |
| Mac with Apple silicon | `mac-arm64.dmg` | [MACOS.md](https://github.com/DavidShapsis/Copper-IDE/blob/main/MACOS.md) |
| Debian, Ubuntu or a Chromebook (Intel or AMD) | `linux-x64.deb` | [LINUX.md](https://github.com/DavidShapsis/Copper-IDE/blob/main/LINUX.md) |

## 0.4.7

The first public version.
