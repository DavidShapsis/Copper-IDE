"""Draws Copper's file icons and writes the icon theme. Letters are drawn as shapes, so they look the same everywhere.
Usage: make-files.py <JetBrains Mono ExtraBold .woff2> <@phosphor-icons/core/assets folder> <devicon folder> <simple-icons folder>. Needs fonttools and brotli.
Languages and tools show their own logos, from Devicon (MIT) and Simple Icons (CC0). The logos belong to their owners."""
import json, pathlib, re, shutil, sys
from fontTools.pens.boundsPen import BoundsPen
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont
root = pathlib.Path(__file__).parent.parent / 'plugins/copper'; out = root / 'icons'; shutil.rmtree(out, ignore_errors=True); out.mkdir()
font = TTFont(sys.argv[1]); glyphs, cmap = font.getGlyphSet(), font.getBestCmap(); ph = pathlib.Path(sys.argv[2]); dev, simple = pathlib.Path(sys.argv[3]) / 'icons', pathlib.Path(sys.argv[4]) / 'icons'
C = dict(blue='#5b9bd5', yellow='#d9b44a', green='#6fb585', red='#d9705f', copper='#e09a5b', teal='#4fb3a5', purple='#a98bd6', pink='#d58ab0', grey='#8a9b96', orange='#d98544')
def letters(text, color):
    """A filled tile with the letters cut out, readable on light and dark backgrounds."""
    k = 9.6 if len(text) == 1 else 8.2 if len(text) == 2 else 6.4; k /= font['head'].unitsPerEm / 1.32; adv, d = 0, []; box = [1e9, 1e9, -1e9, -1e9]
    for ch in text:
        b = BoundsPen(glyphs); glyphs[cmap[ord(ch)]].draw(TransformPen(b, (1, 0, 0, 1, adv, 0))); box = [min(box[0], b.bounds[0]), min(box[1], b.bounds[1]), max(box[2], b.bounds[2]), max(box[3], b.bounds[3])]; adv += font['hmtx'][cmap[ord(ch)]][0] * (0.9 if len(text) > 1 else 1)
    k = min(k, 12.2 / (box[2] - box[0]), 9.4 / (box[3] - box[1])); x0, y0, adv = 8 - k * (box[0] + box[2]) / 2, 8 + k * (box[1] + box[3]) / 2, 0
    for ch in text:
        p = SVGPathPen(glyphs, lambda v: f'{v:.2f}'.rstrip('0').rstrip('.')); glyphs[cmap[ord(ch)]].draw(TransformPen(p, (k, 0, 0, -k, x0 + k * adv, y0))); d.append(p.getCommands()); adv += font['hmtx'][cmap[ord(ch)]][0] * (0.9 if len(text) > 1 else 1)
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><rect x=".5" y="1.5" width="15" height="13" rx="3.6" fill="{C[color]}"/><path fill="#0f1514" d="{"".join(d)}"/></svg>'
def shape(name, color, weight='fill'):
    s = (ph / weight / f'{name}-{weight}.svg').read_text(); return re.sub(r'<svg [^>]*>', f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="8 8 240 240" fill="{C[color]}">', s)
def logo(name, kind='original', color=None):
    """The official logo as it is. One that is only black is given a color that shows on dark and light."""
    s = re.sub(r'<\?xml.*?\?>|<!--.*?-->|<!DOCTYPE.*?>', '', (dev / name / f'{name}-{kind}.svg').read_text(), flags=re.S).strip()
    return re.sub(r'<svg ', f'<svg fill="{color}" ', re.sub(r' fill="(#[0-9a-fA-F]{3,6}|black)"', '', s), count=1) if color else s
def mono(name, color): return (simple / f'{name}.svg').read_text().replace('<svg ', f'<svg fill="{color}" ', 1)
# icon: (drawing, extensions, file names, language ids)
I = {
 'python': (logo('python'), 'py pyw pyi', '', 'python'), 'java': (logo('java'), 'java jar class', '', 'java'), 'c': (logo('c'), 'c', '', 'c'), 'cpp': (logo('cplusplus'), 'cpp cc cxx', '', 'cpp'), 'header': (letters('H', 'purple'), 'h hpp hh hxx', '', ''), 'arduino': (logo('arduino'), 'ino pde', '', ''),
 'js': (logo('javascript'), 'js mjs cjs', '', 'javascript'), 'ts': (logo('typescript'), 'ts mts cts', '', 'typescript'), 'html': (logo('html5'), 'html htm xhtml', '', 'html'), 'xml': (letters('<>', 'orange'), 'xml', '', 'xml'), 'css': (logo('css3'), 'css', '', 'css'), 'sass': (logo('sass'), 'scss sass', '', 'scss'), 'less': (letters('#', 'purple'), 'less', '', 'less'),
 'json': (letters('{}', 'yellow'), 'json jsonc json5', '', 'json jsonc'), 'jupyter': (logo('jupyter'), 'ipynb', '', ''), 'markdown': (logo('markdown', color=C['grey']), 'md markdown mdx', '', 'markdown'), 'go': (logo('go'), 'go', '', 'go'), 'rust': (logo('rust', color=C['orange']), 'rs', '', 'rust'), 'csharp': (logo('csharp'), 'cs', '', 'csharp'), 'php': (logo('php'), 'php', '', 'php'), 'ruby': (logo('ruby'), 'rb', '', 'ruby'), 'lua': (logo('lua'), 'lua', '', 'lua'), 'r': (logo('r'), 'r', '', 'r'),
 'shell': (shape('terminal-window', 'green'), 'sh bash zsh fish bat cmd', '.bashrc .profile .zshrc', 'shellscript bat'), 'powershell': (logo('powershell'), 'ps1 psm1 psd1', '', 'powershell'), 'react': (logo('react'), 'jsx tsx', '', 'javascriptreact typescriptreact'), 'jinja': (mono('jinja', C['red']), 'jinja jinja2 j2', '', 'jinja-html jinja'), 'prettier': (mono('prettier', '#f7b93e'), '', '.prettierrc .prettierrc.json .prettierignore', ''), 'kotlin': (logo('kotlin'), 'kt kts', '', ''), 'swift': (logo('swift'), 'swift', '', ''), 'vue': (logo('vuejs'), 'vue', '', ''), 'config': (shape('sliders-horizontal', 'grey', 'bold'), 'yaml yml toml ini cfg conf env properties service', '.env .editorconfig config', 'yaml ini properties'), 'chip': (shape('cpu', 'copper'), 'uf2 bin hex elf mpy pio', '', ''), 'platformio': (mono('platformio', '#f5822a'), '', 'platformio.ini', ''), 'micropython': (mono('micropython', C['grey']), '', 'boot.py', ''),
 'table': (shape('table', 'green'), 'csv tsv xls xlsx ods', '', ''), 'database': (shape('database', 'teal'), 'sql db', '', 'sql'), 'sqlite': (logo('sqlite'), 'sqlite sqlite3', '', ''), 'image': (shape('image', 'pink'), 'png jpg jpeg gif bmp webp svg ico tif tiff', '', ''), 'sound': (shape('music-notes', 'pink'), 'wav mp3 ogg flac m4a', '', ''), 'video': (shape('film-strip', 'pink'), 'mp4 mov avi mkv webm', '', ''), 'cube': (shape('cube', 'copper'), 'stl step stp 3mf obj ply iges igs brep f3d dxf', '', ''),
 'toolpath': (shape('path', 'copper', 'bold'), 'gcode gco nc ngc tap', '', ''), 'board': (shape('circuitry', 'green'), 'gbr ger gtl gbl gts gbs gto gbo gtp gbp gko gm1 gml g1 g2 g3 g4 drl xln exc brd sch', '', ''),
 'archive': (shape('file-zip', 'orange'), 'zip gz tar tgz 7z rar xz whl deb', '', ''), 'pdf': (shape('file-pdf', 'red'), 'pdf', '', ''), 'text': (shape('file-text', 'grey'), 'txt log rst', '', 'log plaintext'), 'git': (logo('git'), '', '.gitignore .gitattributes .gitmodules', 'ignore'), 'lock': (shape('lock-simple', 'grey'), 'lock pem key crt pub', 'package-lock.json', ''), 'license': (shape('scales', 'yellow'), '', 'license license.md license.txt copying', ''), 'readme': (shape('book-open-text', 'copper'), '', 'readme.md readme readme.txt', ''),
 'packages': (shape('package', 'copper'), '', 'requirements.txt pyproject.toml pom.xml', 'pip-requirements'), 'build': (shape('hammer', 'copper'), 'mk', 'makefile', 'makefile'), 'cmake': (logo('cmake'), 'cmake', 'cmakelists.txt', 'cmake'), 'gradle': (logo('gradle', color=C['teal']), 'gradle', 'build.gradle settings.gradle', ''), 'npm': (logo('npm'), '', 'package.json .npmrc', ''), 'docker': (logo('docker'), '', 'dockerfile compose.yaml docker-compose.yml', 'dockerfile'),
 'file': (shape('file', 'grey', 'duotone'), '', '', ''), 'folder': (shape('folder-simple', 'copper', 'duotone'), '', '', ''), 'folder-open': (shape('folder-open', 'copper', 'duotone'), '', '', ''),
}
theme = {'iconDefinitions': {}, 'file': 'file', 'folder': 'folder', 'folderExpanded': 'folder-open', 'rootFolder': 'folder', 'rootFolderExpanded': 'folder-open', 'fileExtensions': {}, 'fileNames': {}, 'languageIds': {}}
for n, (svg, ext, files, langs) in I.items():
    (out / f'{n}.svg').write_text(svg); theme['iconDefinitions'][n] = {'iconPath': f'../icons/{n}.svg'}
    for k, v in (('fileExtensions', ext), ('fileNames', files), ('languageIds', langs)):
        for x in v.split(): theme[k][x] = n
(root / 'themes/files.json').write_text(json.dumps(theme, indent=1) + '\n'); print(len(I), 'file icons')
