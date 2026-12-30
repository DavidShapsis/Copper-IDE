"""Draws Copper's own icon set: takes the codicon font and replaces its shapes with Phosphor icons (MIT, phosphoricons.com).
Every code point stays the same, so no program code changes. Usage: make-icons.py <@phosphor-icons/web folder>. Needs fonttools."""
import csv, json, pathlib, re, sys
from fontTools.pens.transformPen import TransformPen
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.ttLib import TTFont
root = pathlib.Path(__file__).parent.parent; ph = pathlib.Path(sys.argv[1]) / 'src'
base = TTFont(root / 'node_modules/@theia/monaco-editor-core/esm/vs/base/browser/ui/codicons/codicon/codicon.ttf')
MAP = '''add=plus plus=plus remove=minus dash=minus close=x chrome-close=x widget-close=x remove-close=x chrome-minimize=minus chrome-maximize=square chrome-restore=copy-simple
chevron-down=caret-down chevron-up=caret-up chevron-left=caret-left chevron-right=caret-right arrow-up=arrow-up arrow-down=arrow-down arrow-left=arrow-left arrow-right=arrow-right arrow-both=arrows-horizontal arrow-swap=arrows-left-right arrow-circle-up=arrow-circle-up arrow-circle-down=arrow-circle-down arrow-circle-left=arrow-circle-left arrow-circle-right=arrow-circle-right
files=files file=file new-file=file-plus new-folder=folder-plus folder=folder folder-opened=folder-open root-folder=folder-star root-folder-opened=folder-open folder-active=folder-open file-code=file-code file-text=file-text file-media=file-image file-pdf=file-pdf file-zip=file-zip file-binary=file-dashed file-submodule=folders file-symlink-file=file-arrow-up file-symlink-directory=folder-simple-dashed go-to-file=arrow-bend-up-right symbol-file=file symbol-folder=folder
search=magnifying-glass search-stop=magnifying-glass-minus replace=swap replace-all=arrows-clockwise filter=funnel list-filter=funnel-simple filter-filled=funnel@fill zoom-in=magnifying-glass-plus zoom-out=magnifying-glass-minus case-sensitive=text-aa regex=asterisk
source-control=git-branch git-branch=git-branch git-commit=git-commit git-merge=git-merge git-pull-request=git-pull-request git-compare=git-diff compare-changes=git-diff diff-multiple=stack diff=git-diff repo=git-fork repo-forked=git-fork repo-clone=copy repo-pull=arrow-line-down repo-push=arrow-line-up git-fetch=cloud-arrow-down git-stash=archive git-stash-apply=archive git-stash-pop=tray-arrow-up history=clock-counter-clockwise discard=arrow-counter-clockwise redo=arrow-clockwise
debug-alt=bug-beetle debug=bug-beetle debug-alt-small=bug-beetle bug=bug debug-start=play debug-pause=pause debug-stop=stop debug-continue=skip-forward debug-restart=arrow-clockwise debug-step-over=arrow-bend-down-right debug-step-into=arrow-line-down debug-step-out=arrow-line-up debug-step-back=arrow-bend-up-left debug-reverse-continue=rewind debug-disconnect=plugs debug-console=terminal debug-all=bug-beetle debug-rerun=arrow-clockwise debug-coverage=shield-check debug-line-by-line=list-bullets
run=play play=play play-circle=play-circle stop=stop stop-circle=stop-circle run-all=fast-forward run-above=caret-double-up run-below=caret-double-down
extensions=puzzle-piece beaker=flask beaker-stop=flask package=package chip=cpu circuit-board=circuitry server=hard-drives server-environment=hard-drives server-process=gear-six vm=monitor remote=plugs-connected plug=plug database=database pulse=pulse lightbulb=lightbulb lightbulb-autofix=lightbulb-filament light-bulb=lightbulb sparkle=sparkle sparkle-filled=sparkle@fill snake=file-py graph-line=chart-line graph=chart-bar dashboard=gauge device-mobile=device-mobile
settings-gear=gear-six gear=gear-six settings=sliders-horizontal menu=list three-bars=list account=user-circle person=user organization=users ellipsis=dots-three kebab-vertical=dots-three-vertical more=dots-three gripper=dots-six-vertical grabber=dots-six
terminal=terminal-window terminal-bash=terminal-window terminal-powershell=terminal-window terminal-cmd=terminal-window terminal-linux=terminal-window output=article preview=eye open-preview=book-open-text book=book-open library=books notebook=notebook markdown=markdown-logo
split-horizontal=square-split-horizontal split-vertical=square-split-vertical layout-panel=square-half-bottom layout-sidebar-left=sidebar-simple window=app-window multiple-windows=browsers open-in-window=arrow-square-out link-external=arrow-square-out link=link empty-window=app-window screen-full=arrows-out screen-normal=arrows-in editor-layout=columns
clear-all=broom collapse-all=arrows-in-line-vertical expand-all=arrows-out-line-vertical fold=arrows-in-line-vertical unfold=arrows-out-line-vertical fold-down=caret-down fold-up=caret-up list-tree=tree-structure list-flat=list-bullets list-unordered=list-bullets list-ordered=list-numbers list-selection=list-checks checklist=list-checks tasklist=list-checks type-hierarchy=tree-structure references=quotes
save=floppy-disk save-as=floppy-disk-back save-all=floppy-disk edit=pencil-simple pencil=pencil-simple trash=trash copy=copy clippy=clipboard-text attach=paperclip pin=push-pin pinned=push-pin@fill lock=lock-simple unlock=lock-simple-open key=key shield=shield eye=eye eye-closed=eye-slash bookmark=bookmark-simple tag=tag star-empty=star star-full=star@fill star-half=star-half heart=heart thumbsup=thumbs-up thumbsdown=thumbs-down
refresh=arrows-clockwise sync=arrows-clockwise loading=circle-notch cloud=cloud cloud-upload=cloud-arrow-up cloud-download=cloud-arrow-down desktop-download=download-simple export=export globe=globe-hemisphere-west home=house bell=bell bell-dot=bell-ringing bell-slash=bell-slash clock=clock calendar=calendar-blank mail=envelope comment=chat-circle comment-discussion=chats inbox=tray rss=rss megaphone=megaphone rocket=rocket-launch tools=wrench wand=magic-wand symbol-color=palette paintcan=paint-bucket target=crosshair location=map-pin
info=info warning=warning error=x-circle question=question check=check check-all=checks pass=check-circle pass-filled=check-circle@fill verified=seal-check verified-filled=seal-check@fill issues=warning-circle alert=warning report=warning-octagon circle-slash=prohibit circle-large=circle sign-in=sign-in sign-out=sign-out robot=robot table=table json=brackets-curly code=code bracket=brackets-curly bracket-dot=brackets-curly bracket-error=brackets-curly quote=quotes versions=stack layers=stack issue-reopened=arrow-counter-clockwise
symbol-method=function symbol-class=shapes symbol-field=cube-transparent symbol-variable=brackets-square symbol-interface=share-network symbol-module=package symbol-namespace=brackets-curly symbol-property=wrench symbol-event=lightning symbol-snippet=scissors symbol-keyword=text-t symbol-constant=pi symbol-string=quotes symbol-numeric=hash symbol-boolean=toggle-left symbol-array=brackets-square symbol-object=brackets-curly symbol-key=key symbol-enum=list-dashes symbol-enum-member=list-dashes symbol-structure=tree-structure symbol-parameter=brackets-angle symbol-ruler=ruler symbol-operator=plus-minus symbol-reference=link symbol-misc=diamond open-in-product=arrow-square-out layout=layout move=arrows-out-cardinal insert=plus-square go-to-search=magnifying-glass'''
names = {r['short_name']: int(r['unicode'], 16) for r in csv.DictReader(open(root / 'node_modules/@vscode/codicons/dist/codicon.csv'))}
fonts = {}
def source(weight):
    if weight not in fonts:
        t = TTFont(next((ph / weight).glob('*.ttf'))); css = (ph / weight / 'style.css').read_text()
        points = {n: int(c, 16) for n, c in re.findall(r'\.ph-([a-z0-9-]+):before\s*\{\s*content:\s*"\\([0-9a-f]+)"', css)}
        fonts[weight] = t, t.getGlyphSet(), t.getBestCmap(), points
    return fonts[weight]
cmap, glyf, hmtx, done, missing = base.getBestCmap(), base['glyf'], base['hmtx'], {}, []
UPM = base['head'].unitsPerEm; hh = base['hhea']; mid = (hh.ascent + hh.descent) / 2; size = 1.06 * UPM / 1024
for pair in MAP.split():
    name, to = pair.split('='); to, _, weight = to.partition('@'); u = names.get(name)
    f, glyphs, fc, points = source(weight or 'regular'); suffix = to if not weight else f'{to}-{weight}'
    p = points.get(to) or points.get(suffix)
    if u not in cmap: continue  # a name this font does not have
    if not p: missing.append(pair); continue
    pen = TTGlyphPen(None); glyphs[fc[p]].draw(TransformPen(pen, (size, 0, 0, size, UPM / 2 - 512 * size, mid - 448 * size))); g = pen.glyph(); g.recalcBounds(None); glyf[cmap[u]] = g; hmtx[cmap[u]] = (UPM, g.xMin); done[u] = to
if missing: raise SystemExit('No such Phosphor icon: ' + ' '.join(missing))
for n in base['name'].names:
    if n.nameID in (1, 4, 6, 16): n.string = 'copper-icons'
base['name'].setName('Copper icons. Shapes from Phosphor Icons (MIT) and Codicons (CC BY 4.0, changed).', 0, 3, 1, 0x409)
base.save(root / 'resources/look/icons.ttf'); print(len(done), 'of', len(cmap), 'icons redrawn')
