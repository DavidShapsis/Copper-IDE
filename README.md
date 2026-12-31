# Copper

An IDE for Python, Java, C++, microcontrollers and Raspberry Pi. Built on Eclipse Theia.

![Copper with a Pico W project: the code, the pinout of the board beside it and a program running in the terminal](docs/copper.png)

## Install

Download the newest version from [Releases](https://github.com/DavidShapsis/Copper-IDE/releases/latest).

| System | Processor | File | Guide |
| --- | --- | --- | --- |
| Windows 11 (64-bit) | Intel or AMD | `Copper-<version>-win-x64.zip` | [WINDOWS.md](WINDOWS.md) |
| macOS | Apple silicon (M1 or newer) | `Copper-<version>-mac-arm64.dmg` | [MACOS.md](MACOS.md) |
| Debian, Ubuntu or a Chromebook | Intel or AMD | `Copper-<version>-linux-x64.deb` | [LINUX.md](LINUX.md) |

**Not supported:** Windows on ARM (Snapdragon), Intel Macs, and running Copper on ARM Linux, such as a Raspberry Pi or an ARM Chromebook. Connecting to a Raspberry Pi from Copper works from any supported computer.

Copper is an early version. Every version is started and tried automatically on Windows, macOS and Linux before it is published. Boards, a real Raspberry Pi and signing in to GitHub are not part of that, so problems there are possible.

## Everyday use

| To do this | Use |
| --- | --- |
| Run a file | Ctrl+F5 |
| Debug Python, C++ or Java | F5 |
| Format a file | Shift+Alt+F |
| Run on a MicroPython board | Ctrl+Alt+B |
| Build and upload C++ to a board | Ctrl+Alt+U |
| Run on a Pi | Ctrl+Alt+P |
| Open the Home page | The house at the top left |
| Open Claude Code | Ctrl+Alt+C |
| Pinouts and cheat sheets | Ctrl+Alt+K |
| Pico example scripts | Home, or F1, then "Pico Examples" |
| See and control a Pi desktop | Pi panel, screen icon next to a connected Pi |
| Run the suggested terminal fix | Ctrl+Alt+F |
| New Jupyter notebook | Home |
| View a 3D model or Gerber from anywhere | Ctrl+Alt+M |
| Settings, accounts, file encoding and indentation | The two icons at the top right |
| Hide the terminals without closing them | The down arrow in the panel. The strip at the bottom opens it again |
| Everything else Copper adds | **Tools** menu |
| Every command | Ctrl+Shift+P, then type Board, Pi or Copper |

- **Boards:** opening the file list stops the program running on the board, as in Thonny.
- **New firmware:** Install MicroPython in the Boards panel offers every official board, variant and version, builds from board makers, and CircuitPython.
- **Pinouts:** right-click a board or a Pi and choose Pinout. The data comes from MicroPython, Raspberry Pi and Espressif.
- **Terminal:** PowerShell by default on Windows, and your normal shell on Linux. After a slip such as `pip install opencv`, Copper offers the right command. Turn this off with the setting `copper.terminal.suggestions`.
- **Python:** the box icon on the left opens a window with your environments and packages. Project environments go in `.venv`. Shared ones go in `%USERPROFILE%\.copper\envs`.
- **Models and boards:** click an STL, STEP, 3MF, OBJ, PLY, IGES, G-code, Gerber or drill file in the file list and it opens in a viewer. For a whole board, right-click a folder or zip and choose **Manufacturing Viewer > View Circuit Board**. **Measure** (M) snaps to corners, edges, holes and faces, and to pads on a board. Hold Shift for any point on the surface. **Open as text** shows the file itself. A viewer uses memory only while its tab is in front.
- **Missing packages:** a few seconds after you open a folder, Copper reads its imports and requirement files and offers to install what is missing. It uses plain rules, no AI model, and stops early in very big folders. The package window has the same as a button. Turn the message off with `copper.folder.suggestions`.
- **.gitignore:** open an empty one and Copper offers to fill it in for what the folder holds. **Tools > Fill In .gitignore** adds missing lines to one you already have.
- **Pi-only imports:** modules such as `picamera2` are not listed as errors. They are a note at the end of Problems. For one that Copper does not know, use the light bulb and choose "only runs on the Pi".
- **Pin check:** warns about pins used twice, pins that the board does not have and pins that cannot do the job, in MicroPython, gpiozero, RPi.GPIO and Arduino code. Choose the board under **Tools**. It reads plain numbers and constants, not pins that are worked out while the program runs.
- **Board backup:** right-click a board and choose **Back Up Board and Compare**. Copies go to `.copper/board-backups` in your home folder. The program on the board stops while it is copied and then starts again.
- **CSV and Excel:** switch between **Table** and **Raw** at the top left. Raw is the text of a CSV file, which you can edit, or the formulas of an Excel file. Excel files are view only, and old `.xls` files are not supported.
- **Look of code:** VS Code colors, font and spacing. **Tools > Code Style** switches to Copper's own.
- **Beta features:** **Tools > Beta Features**. Sync on save sends each file you save to a Pi or a board. It is off until you turn it on, and it never deletes anything there.
- **Viewer window:** the Manufacturing viewer opens as its own window that you can move, resize and maximize. Pick a file type and a file, or drop one in. The file does not need to be in your open folder.
- **Notebooks:** open an `.ipynb` file and run its cells. They use the Python environment you chose, and Jupyter does not have to be installed. Interactive widgets are not supported.
- **Web pages:** the preview button at the top right of an HTML file shows the page beside the code and refreshes while you type. For a Flask app, run it and type `localhost:5000` in the preview.
- **If buttons stop reacting:** Copper says so and offers **Reload window**. Since 0.4.4 it also reconnects by itself after the computer was asleep.
- **Git window:** the branch icon on the left opens it. Changes, commit and sync are on the left, and all branches are drawn on the right. Click a file or a commit to see what changed. Sync gets new commits, merges them if needed and sends yours. A commit message is suggested as soon as the window opens. It is worked out on your computer from what changed, without an AI model. With Claude Code installed, **Ask Claude** writes one instead: that sends the changed lines to Anthropic and uses your Claude plan. The old side panel is one button away, and Ctrl+Shift+G opens it directly.
- **GitHub:** pull requests, issues and Actions of the open project are in the Source Control panel, under GitHub. Comments and reviews open in the browser.
- **Java:** completion, errors and debugging are built in and start when you open a Java file. Java itself is included, so no JDK is needed for single files. Java support uses about 300 MB of memory for a small project, only after you open a Java file.
- **Extensions:** everything Copper uses is built in. There is no extension store.
- **Pi:** uses your normal `%USERPROFILE%\.ssh\config`. Before the first change, a copy is saved as `config.copper-backup`.
- **Suggestions:** gray text comes from your own project. Tab accepts it. Click the sparkle at the bottom right to turn it off.

## Problems

On Linux, read `~/.copper` where this says `%USERPROFILE%\.copper`.

Open **View > Output** and choose **Copper**. Settings are in `%USERPROFILE%\.copper`. Deleting `%USERPROFILE%\.copper\ide` resets the app. The setup guides explain how to remove Copper.

## Where things are

In the full release zip, these are inside the `source` folder.

| Folder | What it holds |
| --- | --- |
| `main.cjs` | Starts the app and the loading screen |
| `plugins/copper/src` | The features, one file each. The first comment in a file says what it does |
| `plugins/copper/src/pages` | Code and styles of the windows and pages, such as Git and Python Environments |
| `plugins/copper/viewers` | 3D, circuit board and G-code viewers |
| `plugins/copper/test` | Tests, run with `npm test` |
| `scripts` | Build steps. `patch-theia.cjs` holds every change made to Theia |
| `resources/look` | Fonts and styles of the app |

Code is formatted with Prettier, using `.prettierrc`.

## Building from source

Needs Node 22, on Linux for the Windows and Linux packages and on macOS for the Mac one. `vendor/` holds prebuilt native modules.

```
npm ci --ignore-scripts
npm ci --ignore-scripts --prefix plugins/copper
npm rebuild @theia/ffmpeg
node node_modules/electron/install.js
scripts/get-plugins.sh Copper-<version>-linux-x64.deb
```

The last line takes the extensions that are not in this repository out of a released Linux package. Then run `scripts/build-linux.sh`, `scripts/build-win.sh` or `scripts/build-mac.sh`. The first lines of each script say which downloads it needs. `.github/workflows/build.yml` shows all steps. GitHub runs them for all three systems and tries each version on its own system.

The loading screen is `resources/splash.html`. It stays for about 2 seconds at least (`minDuration` in `package.json`). The look is in `resources/look` (styles, icons, fonts), `plugins/copper/themes` (colors) and `plugins/copper/icons` (file icons). `scripts/make-icons.py` and `scripts/make-files.py` draw the icons. `scripts/make-viewers.cjs` bundles the viewers in `plugins/copper/viewers`.

Copper is an independent project. It is not made or endorsed by Microsoft or the Eclipse Foundation. Language and product logos are trademarks of their owners and only mark file types.

Included open source: Eclipse Theia (EPL-2.0), Electron (MIT), VS Code built-in extensions (MIT), BasedPyright (MIT), micropython-stubs (MIT), noVNC (MPL-2.0), Phosphor Icons (MIT), Devicon (MIT) and Simple Icons (CC0) for the language logos, Prettier (MIT), Language Support for Java by Red Hat (EPL-2.0, with its own Java runtime), Debugger for Java (MIT) and Java Debug Server (EPL-1.0), Better Jinja (MIT), Codicons by Microsoft (CC BY 4.0, changed: many shapes were replaced), JetBrains Mono (OFL 1.1), Droid Sans Mono (Apache-2.0), three.js (MIT), gerber-to-svg and pcb-stackup (MIT), occt-import-js and OpenCascade (LGPL-2.1, unchanged files in `plugins/copper/media/maker`), clangd (Apache-2.0 with LLVM exception), uv (MIT or Apache-2.0), serialport (MIT), ssh2 (MIT). Firmware lists come from MicroPython (MIT) and Thonny (MIT). I2C addresses come from Adafruit (MIT).

## License

Copper is licensed under the [Eclipse Public License 2.0](LICENSE). The parts listed above keep their own licenses.
