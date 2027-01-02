# Copper on Linux, Chromebooks and Raspberry Pi

For Debian, Ubuntu, ChromeOS and Raspberry Pi OS. `uname -m` shows which file you need:

| `uname -m` prints | Computer | File |
| --- | --- | --- |
| `x86_64` | Intel or AMD | `Copper-<version>-linux-x64.deb` |
| `aarch64` | Raspberry Pi 4 or 5, ARM Chromebook | `Copper-<version>-linux-arm64.deb` |

On a Raspberry Pi you also need the 64-bit Raspberry Pi OS with a desktop. 4 GB of memory or more is best. If `dpkg --print-architecture` prints `armhf`, the system is 32-bit and cannot run Copper.

## Install

1. **Chromebook only:** turn on Linux in Settings, then move the `.deb` file into **Linux files** in the Files app. ChromeOS no longer installs `.deb` files with a right-click, so use the terminal.
2. In the folder that holds the file (`cd ~` on a Chromebook), run:

   ```
   sudo apt update
   sudo apt install ./Copper-*-linux-*.deb
   ```

3. Open Copper from the app launcher, or run `copper-ide`.

If several files are in the folder, write the full file name instead of the `*`.

## Update

Copper looks for a new version once a day, downloads it and tells you. To look right away, open the settings menu (the gear) and choose **Check for Updates**. The window shows what is new and installs it with one button. The terminal in Copper may ask for your password.

By hand, or from a version before 0.5.0: close Copper and install the newer file the same way. To remove the old version first:

```
sudo apt remove copper-ide
```

Settings and Python environments are kept, because they are in `~/.copper`.

## Uninstall

```
sudo apt remove copper-ide
```

To remove everything, also run the line below. **It deletes your settings, shared Python environments, board backups and the Claude Code chat.**

```
rm -rf ~/.copper
```

## Boards

- **Chromebook:** plug in the board and choose **Connect to Linux**.
- **If the port is refused:** run `sudo usermod -aG dialout $USER`, then restart Linux.
- **Installing MicroPython on a Pico on a Chromebook:** when the Pico drive appears in the Files app, right-click it and choose **Share with Linux**.

## If something goes wrong

- Open **View > Output** and choose **Copper** to see messages.
- To reset the app, close it and delete `~/.copper/ide`. This also removes the Claude Code chat, which you can install again on the Home page.
