# Copper on Linux and Chromebooks

For Debian, Ubuntu and ChromeOS on an Intel or AMD processor. `uname -m` must print `x86_64`.

## Install

1. **Chromebook only:** turn on Linux in Settings, then move the `.deb` file into **Linux files** in the Files app. ChromeOS no longer installs `.deb` files with a right-click, so use the terminal.
2. In the folder that holds the file (`cd ~` on a Chromebook), run:

   ```
   sudo apt update
   sudo apt install ./Copper-*-linux-x64.deb
   ```

3. Open Copper from the app launcher, or run `copper-ide`.

If several versions are in the folder, write the full file name instead of the `*`.

## Update

Close Copper and install the newer file the same way. To remove the old version first:

```
sudo apt remove copper-ide
```

Settings and Python environments are kept, because they are in `~/.copper`.

## Uninstall

```
sudo apt remove copper-ide
```

To remove everything, also run the line below. **It deletes your settings, shared Python environments and board backups.**

```
rm -rf ~/.copper
```

## Boards

- **Chromebook:** plug in the board and choose **Connect to Linux**.
- **If the port is refused:** run `sudo usermod -aG dialout $USER`, then restart Linux.
- **Installing MicroPython on a Pico on a Chromebook:** when the Pico drive appears in the Files app, right-click it and choose **Share with Linux**.

## If something goes wrong

- Open **View > Output** and choose **Copper** to see messages.
- To reset the app, close it and delete `~/.copper/ide`.
