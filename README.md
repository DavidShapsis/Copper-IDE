# Copper

An IDE for Python, Java, C++, microcontrollers and Raspberry Pi. Built on Eclipse Theia.

![A tour of Copper: running a Python file, suggestions from the project, an error in plain words, the wiring for a Pico, syncing with a board, a commit in the Git window and a 3D model](docs/demo.gif)

## Gallery

<table>
  <tr>
    <td width="50%"><a href="docs/run.png"><img src="docs/run.png" alt="A Python file with its output in the terminal below"></a><br><b>Run a file</b><br>Python, C++ and Java with one button</td>
    <td width="50%"><a href="docs/debugger.png"><img src="docs/debugger.png" alt="The debugger stopped at a breakpoint, with the variables at the left"></a><br><b>Debug</b><br>Stop at a line and look at the variables</td>
  </tr>
  <tr>
    <td width="50%"><a href="docs/wiring.png"><img src="docs/wiring.png" alt="A MicroPython file beside a drawing of a Pico with the pins that the code uses"></a><br><b>Wiring from your code</b><br>What to connect to each pin, without AI</td>
    <td width="50%"><a href="docs/sync.png"><img src="docs/sync.png" alt="The sync window with changed, new and extra files"></a><br><b>Sync with a board</b><br>See what is different, then send only that</td>
  </tr>
  <tr>
    <td width="50%"><a href="docs/pinout.png"><img src="docs/pinout.png" alt="The pinout of a Pico with the functions of each pin"></a><br><b>Pinouts</b><br>Pico, Raspberry Pi, ESP32 and SAMD21</td>
    <td width="50%"><a href="docs/git.png"><img src="docs/git.png" alt="The Git window with changes and the history of two branches"></a><br><b>Git</b><br>All branches in one window, with a commit message ready</td>
  </tr>
  <tr>
    <td width="50%"><a href="docs/explain.png"><img src="docs/explain.png" alt="Three selected lines with an explanation by Claude below them"></a><br><b>Explain code</b><br>Optional, with Claude or Copilot</td>
    <td width="50%"><a href="docs/3d-model.png"><img src="docs/3d-model.png" alt="A gear in the 3D viewer with its size and volume"></a><br><b>3D models and circuit boards</b><br>View and measure STL, STEP and Gerber files</td>
  </tr>
</table>

Click a picture to see it in full size. They were taken with Copper 0.6.1 on Linux. The board in them is simulated.

## Install

Download the newest version from [Releases](https://github.com/DavidShapsis/Copper-IDE/releases/latest).

| System | Processor | File | Guide |
| --- | --- | --- | --- |
| Windows 11 (64-bit) | Intel or AMD | `Copper-<version>-win-x64-setup.exe`, or the `.zip` without an installer | [WINDOWS.md](WINDOWS.md) |
| macOS | Apple silicon (M1 or newer) | `Copper-<version>-mac-arm64.dmg` | [MACOS.md](MACOS.md) |
| Debian, Ubuntu or a Chromebook | Intel or AMD | `Copper-<version>-linux-x64.deb` | [LINUX.md](LINUX.md) |
| Raspberry Pi OS, or an ARM Chromebook | ARM, 64-bit | `Copper-<version>-linux-arm64.deb` | [LINUX.md](LINUX.md) |

Copper runs on a Raspberry Pi 4 or 5 with 64-bit Raspberry Pi OS and a desktop, best with 4 GB of memory or more. You can connect to smaller Pis from any computer. Windows on ARM (Snapdragon) and Intel Macs are not supported.

From 0.5.0 on, Copper updates itself: it looks for a new version once a day and tells you. **Check for Updates** in the settings menu shows what is new and installs it with one button.

Every version is started and tried automatically on each system before it is published. Real boards, a real Raspberry Pi, and answers from Copilot and Claude are not part of that, so problems there are possible.

<details>
<summary><b>Check your download (optional)</b></summary>

Every release page lists a SHA-256 checksum for each file. It is a fingerprint: if your copy gives the same one, the download is complete and unchanged. If not, download it again.

| System | Command |
| --- | --- |
| Windows (PowerShell) | `Get-FileHash Copper-<version>-win-x64-setup.exe` |
| macOS | `shasum -a 256 Copper-<version>-mac-arm64.dmg` |
| Linux | `sha256sum Copper-<version>-linux-<processor>.deb` |

Capital letters do not matter.

</details>

## Features

Click one to open it. Everything is built in, so there is no extension store.

<details>
<summary><b>Python and notebooks</b></summary>

- **Environments:** the box icon on the left shows your environments and packages. Project ones go in `.venv`, shared ones in `~/.copper/envs`.
- **Missing packages:** Copper reads the imports of a folder and offers to install what is missing. Setting: `copper.folder.suggestions`.
- **Notebooks:** open an `.ipynb` file and run its cells, without installing Jupyter. Interactive widgets are not supported.
- **Errors in plain words:** when a program stops with an error, Copper says what it means and where. With Copilot or Claude, **Fix with** proposes a change. Setting: `copper.errors.explain`.
- **Pi-only imports** such as `picamera2` are a note, not an error. For others, use the light bulb and choose "only runs on the Pi".

</details>
<details>
<summary><b>Java and C++</b></summary>

- Suggestions, errors and debugging start when you open a file.
- **Java** is included, so single files need no JDK. It uses about 300 MB of memory, only after you open a Java file.
- **C++** needs a compiler. Copper offers to install one.

</details>
<details>
<summary><b>Microcontroller boards</b></summary>

- **Files:** opening the file list of a board stops its program, as in Thonny.
- **Sync:** the sync button next to a connected Pico, ESP32 or SAMD21 makes it match your open folder, or the other way around. Copper shows first what is new, changed or only on the board, and sends only what changed. Nothing is deleted on the board unless you tick it. A program that runs there is stopped after asking and then started again. To sync only a folder inside the open one, right-click it and choose **Sync with Board**.
- **Sync on save:** a switch below the connected board. Each file you save is then also sent to it.
- **CircuitPython** boards are synced through their `CIRCUITPY` drive, so the computer has to see it. On a Chromebook, share that drive with Linux first.
- **Firmware:** the Boards panel installs official MicroPython, builds from board makers, and CircuitPython.
- **Pinouts:** right-click a board or a Pi and choose Pinout.
- **Wiring from your code:** the button with a plug above a file that uses pins shows what to connect to each pin, and follows while you type. It works for MicroPython, CircuitPython, `gpiozero`, `RPi.GPIO` and Arduino code, without AI, with a drawing for the boards in the cheat sheets. It guesses the parts from the names in your code, so check it before you switch on the power.
- **Libraries:** when an import is missing on the board, Copper offers to install it. **Tools > Install Library on Board** shows all of them.
- **I2C:** **Tools > Find I2C Devices** lists what is connected, with likely names.
- **Pin check:** warns about pins that are used twice, do not exist or cannot do the job. Choose the board under **Tools**.
- **Backup:** right-click a board and choose **Back Up Board and Compare**. Copies go to `~/.copper/board-backups`.

</details>
<details>
<summary><b>Raspberry Pi</b></summary>

- Edit files, run programs and open terminals on a Pi over SSH.
- The screen icon next to a connected Pi shows its desktop, and you can control it.
- Copper uses your normal `~/.ssh/config` and saves a copy as `config.copper-backup` before the first change.

</details>
<details>
<summary><b>Git and GitHub</b></summary>

- **Git window:** the branch icon on the left. Changes, commit and sync are on the left, all branches on the right.
- **Commit messages** are suggested on your computer, without an AI model. With Claude Code installed, **Ask Claude** writes one: that sends the changed lines to Anthropic and uses your Claude plan.
- **GitHub:** pull requests, issues and Actions are in the Source Control panel (Ctrl+Shift+G).
- **Secrets:** before a commit or push, Copper looks for passwords and keys and asks. After a commit in a terminal, it warns. Setting: `copper.secrets.check`.
- **.gitignore:** Copper offers to fill in an empty one. **Tools > Fill In .gitignore** adds missing lines.

</details>
<details>
<summary><b>3D models and circuit boards</b></summary>

- Click an STL, STEP, 3MF, OBJ, PLY, IGES, G-code, Gerber or drill file to view it.
- For a whole board, right-click a folder or zip and choose **Manufacturing Viewer > View Circuit Board**.
- **Measure** (M) snaps to corners, edges, holes, faces and pads. Hold Shift for any point.
- Ctrl+Alt+M opens the viewer in its own window, for files from anywhere.

</details>
<details>
<summary><b>CSV, Excel and web pages</b></summary>

- **CSV and Excel:** switch between **Table** and **Raw** at the top left. Excel files are view only, and old `.xls` files are not supported.
- **Web pages:** the preview button of an HTML file shows the page while you type. For a Flask app, run it and type `localhost:5000` in the preview.

</details>
<details>
<summary><b>Editor and terminal</b></summary>

- **Terminal:** after a slip such as `pip install opencv`, Copper offers the right command. Setting: `copper.terminal.suggestions`.
- **Suggestions:** gray text comes from your own project. Tab accepts it. The sparkle at the bottom right turns it all off and on.
- **Claude Code (optional):** press **Install** on the Home page to chat with Claude beside your code. This is Anthropic's own extension. Copper downloads it from [Open VSX](https://open-vsx.org/extension/Anthropic/claude-code) (about 180 MB, 360 MB installed) and checks it, because its license does not allow Copper to include it. It needs a paid Claude plan or a Console account, and sends your messages and the code Claude reads to Anthropic. Sign in there or with the account button at the top right. Signing out also removes Claude Code's saved sign-ins to MCP servers. **Remove Claude Code** in the command list (Ctrl+Shift+P) takes it out again.
- **GitHub Copilot (optional):** turn on the **Copilot** switch at the bottom right and sign in, and gray text can complete whole functions. Off stops it, but keeps you signed in. This sends the code around the cursor and from open files to GitHub, but never files such as `.env` or keys.
- **Look of code:** **Tools > Code Style** switches between VS Code's look and Copper's own.
- **Sync on save to a Pi (beta):** sends each saved file to a Pi. Turn it on in **Tools > Beta Features**. It never deletes anything there. Boards have their own switch in the Boards panel.

</details>
<details>
<summary><b>Help from Copilot or Claude (optional)</b></summary>

These buttons are there when Copilot is switched on or Claude is signed in. With both, you choose. Nothing in your file changes until you press **Apply**.

- **Explain:** select code and press the question mark next to it.
- **Edit with a sentence:** select code, press the pencil with the star and say what should change.
- **Fix an error:** when a Python program stops, press **Fix with Copilot** or **Fix with Claude** in the message. The light bulb at a red line offers it too.
- **Left to do:** the checklist button above a code file lists what still has to be coded, based on comments, empty functions and missing parts. **Fix one by one** then proposes one change after the other.

Each of them sends the open file to GitHub or Anthropic and counts toward your plan there. Fixing an error also sends the end of the program's output. Files such as `.env` and keys are never sent. Answers can be wrong, so read a change before you apply it.

</details>
<details>
<summary><b>Keyboard shortcuts</b></summary>

On a Mac, some shortcuts use Cmd instead of Ctrl.

| To do this | Use |
| --- | --- |
| Run a file | Ctrl+F5 |
| Debug Python, C++ or Java | F5 |
| Format a file | Shift+Alt+F |
| Run on a MicroPython board | Ctrl+Alt+B |
| Build and upload C++ to a board | Ctrl+Alt+U |
| Run on a Pi | Ctrl+Alt+P |
| Pinouts and cheat sheets | Ctrl+Alt+K |
| 3D and circuit board viewer | Ctrl+Alt+M |
| Run the suggested terminal fix | Ctrl+Alt+F |
| Open Claude Code | Ctrl+Alt+C |
| Every command | Ctrl+Shift+P, then type Board, Pi or Copper |

The house at the top left opens Home. The **Tools** menu has everything Copper adds.

</details>

## Problems

Open **View > Output** and choose **Copper** to see what happened. Settings are in `~/.copper` (`%USERPROFILE%\.copper` on Windows). Deleting the `ide` folder in it resets the app. The setup guides explain how to remove Copper.

## Counting users

Once a day, Copper downloads a tiny file from the [releases](https://github.com/DavidShapsis/Copper-IDE/releases/tag/counter) of this project, and GitHub counts the downloads. That shows me how many people use Copper, on which systems and in which version. It sends no name, no ID and nothing about your files. Like with any download, GitHub sees your IP address, but I do not. [The results are public](https://github.com/DavidShapsis/Copper-IDE/tree/stats).

Copper tells you when it counts. To stop it, choose **Opt Out** there, or turn off the setting `copper.countMe`. Copper counts that once, with another file, and then never again.

## For developers

<details>
<summary><b>Where things are</b></summary>

| Folder | What it holds |
| --- | --- |
| `main.cjs` | Starts the app and the loading screen |
| `plugins/copper/src` | The features, one file each. The first comment in a file says what it does |
| `plugins/copper/src/pages` | Code and styles of the windows and pages |
| `plugins/copper/viewers` | 3D, circuit board and G-code viewers |
| `plugins/copper/test` | Tests, run with `npm test` |
| `plugins/copper/themes`, `icons` | Colors and file icons |
| `scripts` | Build steps. `patch-theia.cjs` holds every change made to Theia |
| `resources/look` | Fonts, icons and styles of the app |
| `resources/update` | Swaps the files during an update |

Code is formatted with Prettier, using `.prettierrc`.

</details>
<details>
<summary><b>Building from source</b></summary>

Needs Node 22. The Windows and Linux packages are built on Linux, the Mac one on macOS.

```
npm ci --ignore-scripts
npm ci --ignore-scripts --prefix plugins/copper
npm rebuild @theia/ffmpeg
node node_modules/electron/install.js
scripts/get-plugins.sh Copper-<version>-linux-x64.deb
```

The last line takes the extensions that are not in this repository out of a released Linux package. Then run `scripts/build-linux.sh`, `scripts/build-win.sh` or `scripts/build-mac.sh`. The first lines of each script say which downloads it needs.

GitHub does all of this for every system: see `.github/workflows/build.yml`.

</details>
<details>
<summary><b>Included open source</b></summary>

Included open source: Eclipse Theia (EPL-2.0), Electron (MIT), VS Code built-in extensions (MIT), BasedPyright (MIT), micropython-stubs (MIT), noVNC (MPL-2.0), Phosphor Icons (MIT), Devicon (MIT) and Simple Icons (CC0) for the language logos, Prettier (MIT), Language Support for Java by Red Hat (EPL-2.0, with its own Java runtime), Debugger for Java (MIT) and Java Debug Server (EPL-1.0), Better Jinja (MIT), Codicons by Microsoft (CC BY 4.0, changed: many shapes were replaced), JetBrains Mono (OFL 1.1), Droid Sans Mono (Apache-2.0), three.js (MIT), gerber-to-svg and pcb-stackup (MIT), occt-import-js and OpenCascade (LGPL-2.1, unchanged files in `plugins/copper/media/maker`), clangd (Apache-2.0 with LLVM exception), uv (MIT or Apache-2.0), serialport (MIT), ssh2 (MIT). Setup for Windows is made with NSIS (zlib license) and 7-Zip (LGPL-2.1). Firmware lists come from MicroPython (MIT) and Thonny (MIT). I2C addresses come from Adafruit (MIT).

</details>

## License

Copper is licensed under the [Eclipse Public License 2.0](LICENSE). The included parts keep their own licenses.

Copper is an independent project. It is not made or endorsed by Microsoft or the Eclipse Foundation. Language and product logos are trademarks of their owners and only mark file types.
