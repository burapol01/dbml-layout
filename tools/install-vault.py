#!/usr/bin/env python3
"""Install the built DBML Layout assets into an Obsidian vault, with a verified rollback.

  install   copy release/{main.js,manifest.json,styles.css} into <vault>/.obsidian/plugins/dbml-layout.
            With --switch-from <old id>, also move from that plugin: copy its data.json (saved
            layouts) once, enable dbml-layout in its place, and repoint open tabs of its view.
            The old plugin folder is left on disk, disabled, for rollback.
  rollback  put back every file the install changed, from the record directory it wrote.

Never writes .dbml files or the old plugin's folder; checks both before and after.
Run `npm run build` first. Switching or rolling back needs Obsidian closed.
"""
import argparse, hashlib, json, os, shutil, subprocess, sys, time, zipfile
from pathlib import Path

PLUGIN_ID = 'dbml-layout'
VIEW = 'dbml-layout-view'
ASSETS = ('main.js', 'manifest.json', 'styles.css')
WORKSPACE_FILES = ('workspace.json', 'workspace-mobile.json')


def skip(name):
    # macOS metadata: AppleDouble files appear and vanish on their own on exFAT/FAT drives.
    return name.startswith('._') or name == '.DS_Store'


def rmtree(path):
    # On exFAT, deleting a file also deletes its ._ partner, which shutil.rmtree then fails to find.
    def gone(func, p, exc):
        if not isinstance(exc[1] if isinstance(exc, tuple) else exc, FileNotFoundError):
            raise exc[1] if isinstance(exc, tuple) else exc
    shutil.rmtree(path, onerror=gone)


def move_dir(src, dst):
    shutil.copytree(src, dst, ignore=lambda d, names: [n for n in names if skip(n)])
    rmtree(src)


def sha(p):
    return hashlib.sha256(Path(p).read_bytes()).hexdigest()


def die(msg):
    sys.exit('STOP: ' + msg)


def obsidian_running():
    # The user's Obsidian, not disposable QA instances started with their own profile.
    if os.environ.get('DBML_INSTALL_TEST_VAULT') == '1':  # unit tests on throwaway vaults only
        return False
    out = subprocess.run(['ps', '-axo', 'args='], capture_output=True, text=True).stdout
    return any(l.startswith('/Applications/Obsidian.app/Contents/MacOS/Obsidian') and '--user-data-dir' not in l
               for l in out.splitlines())


def dbml_files(vault):
    out = {}
    for root, dirs, files in os.walk(vault):
        dirs[:] = [d for d in dirs if d not in ('.git', '.trash', 'node_modules')]
        for f in files:
            if f.lower().endswith('.dbml') and not skip(f):
                p = Path(root, f)
                out[str(p.relative_to(vault))] = sha(p)
    return out


def folder_hashes(d):
    d = Path(d)
    return {str(p.relative_to(d)): sha(p) for p in sorted(d.rglob('*')) if p.is_file() and not skip(p.name)} if d.is_dir() else {}


def write_atomic(path, data):
    tmp = Path(str(path) + '.dbml-install-tmp')
    tmp.write_bytes(data)
    os.replace(tmp, path)


def retype_views(node, old_view):
    n = 0
    if isinstance(node, dict):
        if node.get('type') == old_view:
            node['type'] = VIEW
            n += 1
        for v in node.values():
            n += retype_views(v, old_view)
    elif isinstance(node, list):
        for v in node:
            n += retype_views(v, old_view)
    return n


class Lock:
    # One install or rollback at a time per vault.
    def __init__(self, obs):
        self.path = obs / 'plugins' / '.dbml-install.lock'
    def __enter__(self):
        try:
            fd = os.open(self.path, os.O_CREAT | os.O_EXCL | os.O_WRONLY)
        except FileExistsError:
            die('another install or rollback is running (%s). If none is, delete that file.' % self.path)
        os.write(fd, str(os.getpid()).encode()); os.close(fd)
    def __exit__(self, *exc):
        try: os.unlink(self.path)
        except FileNotFoundError: pass


def install(a):
    obs = Path(a.vault).resolve() / '.obsidian'
    if a.dry_run or not obs.is_dir():
        return _install(a)
    with Lock(obs):
        return _install(a)


def _install(a):
    vault, release = Path(a.vault).resolve(), Path(a.release).resolve()
    obs = vault / '.obsidian'
    plugins = obs / 'plugins'
    target = plugins / PLUGIN_ID
    record = Path(a.record).resolve()
    if not obs.is_dir():
        die('no .obsidian folder in ' + str(vault))
    if record.exists() and any(record.iterdir()):
        die('record dir must be new or empty: ' + str(record))

    manifest = json.loads((release / 'manifest.json').read_text())
    if manifest.get('id') != PLUGIN_ID:
        die('release manifest id is %r, expected %r' % (manifest.get('id'), PLUGIN_ID))
    assets = {f: sha(release / f) for f in ASSETS}
    for pair in a.expect or []:
        name, want = pair.split('=', 1)
        if assets.get(name) != want:
            die('%s is %s, expected %s (not the tested build)' % (name, assets.get(name), want))

    old = plugins / a.switch_from if a.switch_from else None
    if old is not None and not (old / 'manifest.json').is_file():
        die('old plugin not found: ' + str(old))
    if old is not None and a.old_main and sha(old / 'main.js') != a.old_main:
        die('old plugin main.js is not the expected build')
    if (old is not None or a.require_closed) and obsidian_running():
        if not a.dry_run:
            die('Obsidian is running. Quit it (Cmd+Q), then run again.')
        print('NOTE: Obsidian is running; quit it before the real run.')

    cp_path = obs / 'community-plugins.json'
    enabled = json.loads(cp_path.read_text()) if cp_path.exists() else []
    if not isinstance(enabled, list):
        die('community-plugins.json is not a list')

    # Plan
    old_view = None
    if old is not None:
        old_view = a.switch_from + '-view'
    new_enabled = list(enabled)
    if old is not None and a.switch_from in new_enabled:
        new_enabled[new_enabled.index(a.switch_from)] = PLUGIN_ID
        if new_enabled.count(PLUGIN_ID) > 1:
            first = new_enabled.index(PLUGIN_ID)
            new_enabled = [x for i, x in enumerate(new_enabled) if x != PLUGIN_ID or i == first]
    elif PLUGIN_ID not in new_enabled:
        new_enabled.append(PLUGIN_ID)
    migrate = old is not None and (old / 'data.json').is_file() and not (target / 'data.json').exists()
    ws_changes = {}
    if old_view:
        for name in WORKSPACE_FILES:
            p = obs / name
            if p.is_file():
                doc = json.loads(p.read_text())
                n = retype_views(doc, old_view)
                if n:
                    ws_changes[name] = (doc, n)

    before = {
        'dbml': dbml_files(vault),
        'old_plugin': folder_hashes(old) if old is not None else {},
        'target': folder_hashes(target),
        'config': {n: sha(obs / n) for n in ('community-plugins.json',) + WORKSPACE_FILES if (obs / n).is_file()},
    }
    plan = {
        'vault': str(vault), 'release': str(release), 'assets': assets, 'version': manifest.get('version'),
        'commit': a.commit, 'switch_from': a.switch_from,
        'enabled_before': enabled, 'enabled_after': new_enabled,
        'copy_layout_data': migrate, 'tabs_retyped': {k: v[1] for k, v in ws_changes.items()},
        'replaces_existing_install': bool(before['target']),
    }
    print(json.dumps(plan, indent=1, ensure_ascii=False))
    if a.dry_run:
        print('DRY RUN: nothing written.')
        return

    # Rollback copy first, verified by reading it back.
    record.mkdir(parents=True, exist_ok=True)
    zpath = record / 'rollback.zip'
    with zipfile.ZipFile(zpath, 'w', zipfile.ZIP_DEFLATED) as z:
        for n in before['config']:
            z.write(obs / n, 'config/' + n)
        for rel in before['target']:
            z.write(target / rel, 'target/' + rel)
    with zipfile.ZipFile(zpath) as z:
        for n, h in before['config'].items():
            assert hashlib.sha256(z.read('config/' + n)).hexdigest() == h
        for rel, h in before['target'].items():
            assert hashlib.sha256(z.read('target/' + rel)).hexdigest() == h

    # Install the assets atomically, keeping any data.json already in the target.
    stage = plugins / (PLUGIN_ID + '.dbml-install-new')
    if stage.exists():
        rmtree(stage)
    stage.mkdir()
    for f in ASSETS:
        shutil.copy2(release / f, stage / f)
    if (target / 'data.json').exists():
        shutil.copy2(target / 'data.json', stage / 'data.json')
    elif migrate:
        shutil.copy2(old / 'data.json', stage / 'data.json')
    if target.exists():
        retired = record / 'replaced-install'
        move_dir(target, retired)
    os.replace(stage, target)
    write_atomic(cp_path, (json.dumps(new_enabled, indent=2) + '\n').encode())
    for name, (doc, _) in ws_changes.items():
        write_atomic(obs / name, json.dumps(doc, indent=2).encode())

    # Verify
    after = {'dbml': dbml_files(vault), 'old_plugin': folder_hashes(old) if old is not None else {},
             'target': folder_hashes(target),
             'config': {n: sha(obs / n) for n in ('community-plugins.json',) + WORKSPACE_FILES if (obs / n).is_file()}}
    problems = []
    if after['dbml'] != before['dbml']:
        problems.append('.dbml files changed')
    if after['old_plugin'] != before['old_plugin']:
        problems.append('old plugin folder changed')
    for f in ASSETS:
        if after['target'].get(f) != assets[f]:
            problems.append(f + ' not installed as built')
    if migrate and after['target'].get('data.json') != before['old_plugin'].get('data.json'):
        problems.append('layout data not copied exactly')
    if json.loads(cp_path.read_text()) != new_enabled:
        problems.append('community-plugins.json not as planned')
    result = {**plan, 'time': time.strftime('%Y-%m-%dT%H:%M:%S%z'), 'before': before, 'after': after,
              'rollback_zip_sha256': sha(zpath), 'problems': problems}
    (record / 'installation.json').write_text(json.dumps(result, indent=1, ensure_ascii=False))
    if problems:
        die('installed but verification failed: %s. Roll back with: rollback --record %s' % (problems, record))
    print('INSTALLED %s %s · %d .dbml files unchanged · record %s' % (PLUGIN_ID, manifest.get('version'), len(after['dbml']), record))


def rollback(a):
    info = json.loads((Path(a.record).resolve() / 'installation.json').read_text())
    with Lock(Path(info['vault']) / '.obsidian'):
        _rollback(a)


def _rollback(a):
    record = Path(a.record).resolve()
    info = json.loads((record / 'installation.json').read_text())
    vault = Path(info['vault'])
    obs = vault / '.obsidian'
    target = obs / 'plugins' / PLUGIN_ID
    if obsidian_running():
        die('Obsidian is running. Quit it (Cmd+Q), then run again.')
    dbml_before = dbml_files(vault)
    with zipfile.ZipFile(record / 'rollback.zip') as z:
        for n in info['before']['config']:
            write_atomic(obs / n, z.read('config/' + n))
        removed = record / ('removed-install-' + time.strftime('%Y%m%d-%H%M%S'))
        if target.exists():
            move_dir(target, removed)
        if info['before']['target']:
            target.mkdir(parents=True)
            for rel in info['before']['target']:
                (target / rel).parent.mkdir(parents=True, exist_ok=True)
                (target / rel).write_bytes(z.read('target/' + rel))
    now = {n: sha(obs / n) for n in info['before']['config']}
    ok = now == info['before']['config'] and folder_hashes(target) == info['before']['target'] and dbml_files(vault) == dbml_before
    print('ROLLED BACK' if ok else 'ROLLBACK MISMATCH', json.dumps({'config': now}, indent=1))
    if not ok:
        sys.exit(1)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest='cmd', required=True)
    i = sub.add_parser('install')
    i.add_argument('--vault', required=True)
    i.add_argument('--release', default='release')
    i.add_argument('--record', required=True, help='new folder for installation.json and rollback.zip (outside the vault)')
    i.add_argument('--switch-from', help='old plugin id to replace, e.g. dbml-layout-sidecar')
    i.add_argument('--old-main', help='expected SHA-256 of the old plugin main.js')
    i.add_argument('--expect', action='append', help='name=sha256 of a release asset that must match (tested build)')
    i.add_argument('--commit', help='source commit of the build, recorded')
    i.add_argument('--require-closed', action='store_true')
    i.add_argument('--dry-run', action='store_true')
    r = sub.add_parser('rollback')
    r.add_argument('--record', required=True)
    a = ap.parse_args()
    install(a) if a.cmd == 'install' else rollback(a)


if __name__ == '__main__':
    main()
