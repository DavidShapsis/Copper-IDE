# Copper on a Mac

For Macs with Apple silicon (M1 and newer). There is no version for Intel Macs yet.

## Install

1. Open `Copper-<version>-mac-arm64.dmg` and drag **Copper** onto **Applications**.
2. Open Copper from Applications. It is not signed with an Apple developer account, so macOS blocks it the first time. Close that message.
3. Go to **System Settings > Privacy & Security**, scroll down and press **Open Anyway** next to Copper. This is needed once per version.

Git and the C++ compiler come from Apple's command line tools. If they are missing, run `xcode-select --install` in Terminal.

## Update

Copper looks for a new version once a day, downloads it and tells you. To look right away, open the settings menu (the gear) and choose **Check for Updates**. The window shows what is new and installs it with one button. Copper has to be in Applications for this.

By hand, or from a version before 0.5.0: quit Copper and drag the new version onto **Applications**. Settings and Python environments are kept, because they are in `~/.copper`.

## Uninstall

1. Quit Copper and move it from Applications to the Trash.
2. To remove everything, also delete the folder `~/.copper`. **This deletes your settings, shared Python environments, board backups and the Claude Code chat.**

## If something goes wrong

- Open **View > Output** and choose **Copper** to see messages.
- To reset the app, close it and delete `~/.copper/ide`. This also removes the Claude Code chat, which you can install again on the Home page.

## Good to know

- Every version is built and tested by GitHub on a real Mac, but not with boards or a Pi.
- Copper's own shortcuts use **Control** and **Option**, for example Control+Option+B to run on a board.
