"""Tests for tools/install-vault.py on throwaway vaults. Run: python3 tools/test_install_vault.py"""
import hashlib, json, os, subprocess, sys, tempfile, unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
SCRIPT = HERE / 'install-vault.py'
sha = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()


def run(*args, ok=True):
    env = {**os.environ, 'DBML_INSTALL_TEST_VAULT': '1'}
    r = subprocess.run([sys.executable, str(SCRIPT), *args], capture_output=True, text=True, env=env)
    if ok and r.returncode != 0:
        raise AssertionError(r.stdout + r.stderr)
    return r


class InstallVault(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        self.release = self.tmp / 'release'
        self.release.mkdir()
        (self.release / 'main.js').write_text('module.exports={}')
        (self.release / 'styles.css').write_text('.x{}')
        (self.release / 'manifest.json').write_text(json.dumps({'id': 'dbml-layout', 'version': '9.9.9'}))
        self.vault = self.tmp / 'Vault'
        obs = self.vault / '.obsidian'
        old = obs / 'plugins' / 'old-dbml'
        old.mkdir(parents=True)
        (old / 'main.js').write_text('old')
        (old / 'manifest.json').write_text('{"id":"old-dbml"}')
        (old / 'data.json').write_text(json.dumps({'dbmlLayoutV1': {'version': 1, 'files': {'f:a.dbml': {'t:x': {'x': 1, 'y': 2}}}}}))
        (obs / 'community-plugins.json').write_text(json.dumps(['other', 'old-dbml', 'more']))
        (obs / 'workspace.json').write_text(json.dumps({'main': {'children': [{'type': 'leaf', 'state': {'type': 'old-dbml-view', 'state': {'file': 'a.dbml'}}}]}}))
        (self.vault / 'a.dbml').write_text('Table x {\n  id int\n}\n')
        (self.vault / 'sub').mkdir()
        (self.vault / 'sub' / 'b.dbml').write_text('Table y {\n  id int\n}\n')
        self.obs, self.old = obs, old
        self.snapshot = {p: sha(p) for p in [self.vault / 'a.dbml', self.vault / 'sub' / 'b.dbml', old / 'main.js', old / 'data.json']}

    def install(self, record='rec', *extra, ok=True):
        return run('install', '--vault', str(self.vault), '--release', str(self.release), '--record', str(self.tmp / record),
                   '--switch-from', 'old-dbml', *extra, ok=ok)

    def test_switch_installs_copies_layouts_and_retypes_tabs(self):
        self.install()
        new = self.obs / 'plugins' / 'dbml-layout'
        self.assertEqual(sha(new / 'main.js'), sha(self.release / 'main.js'))
        self.assertEqual(sha(new / 'data.json'), sha(self.old / 'data.json'))
        self.assertEqual(json.loads((self.obs / 'community-plugins.json').read_text()), ['other', 'dbml-layout', 'more'])
        ws = json.loads((self.obs / 'workspace.json').read_text())
        self.assertEqual(ws['main']['children'][0]['state']['type'], 'dbml-layout-view')
        for p, h in self.snapshot.items():
            self.assertEqual(sha(p), h, p)
        rec = json.loads((self.tmp / 'rec' / 'installation.json').read_text())
        self.assertEqual(rec['problems'], [])

    def test_dry_run_writes_nothing(self):
        before = {p: sha(p) for p in self.obs.rglob('*') if p.is_file()}
        r = self.install('dry', '--dry-run')
        self.assertIn('DRY RUN', r.stdout)
        self.assertEqual({p: sha(p) for p in self.obs.rglob('*') if p.is_file()}, before)
        self.assertFalse((self.tmp / 'dry').exists())

    def test_rollback_restores_config_and_removes_new_plugin(self):
        cfg = {n: sha(self.obs / n) for n in ('community-plugins.json', 'workspace.json')}
        self.install()
        run('rollback', '--record', str(self.tmp / 'rec'))
        self.assertEqual({n: sha(self.obs / n) for n in cfg}, cfg)
        self.assertFalse((self.obs / 'plugins' / 'dbml-layout').exists())
        for p, h in self.snapshot.items():
            self.assertEqual(sha(p), h, p)

    def test_upgrade_keeps_the_new_plugins_own_data(self):
        self.install()
        data = self.obs / 'plugins' / 'dbml-layout' / 'data.json'
        data.write_text(json.dumps({'dbmlLayoutV1': {'version': 1, 'files': {}}, 'moved': True}))
        h = sha(data)
        (self.release / 'main.js').write_text('module.exports={v:2}')
        run('install', '--vault', str(self.vault), '--release', str(self.release), '--record', str(self.tmp / 'rec2'))
        self.assertEqual(sha(data), h, 'later installs never replace saved layouts')
        self.assertEqual(sha(self.obs / 'plugins' / 'dbml-layout' / 'main.js'), sha(self.release / 'main.js'))

    def test_refuses_wrong_build_or_wrong_old_plugin(self):
        r = self.install('x1', '--expect', 'main.js=' + '0' * 64, ok=False)
        self.assertIn('not the tested build', r.stderr)
        r = self.install('x2', '--old-main', '0' * 64, ok=False)
        self.assertIn('not the expected build', r.stderr)
        self.assertFalse((self.obs / 'plugins' / 'dbml-layout').exists())

    def test_refuses_a_release_with_another_id(self):
        (self.release / 'manifest.json').write_text(json.dumps({'id': 'something-else'}))
        r = self.install(ok=False)
        self.assertIn('release manifest id', r.stderr)


    def test_appledouble_files_and_lock(self):
        # exFAT drives add ._ partners that vanish with their file; a held lock blocks a second run.
        (self.old / '._main.js').write_text('meta')
        (self.vault / '._a.dbml').write_text('meta')
        lock = self.obs / 'plugins' / '.dbml-install.lock'
        lock.write_text('1')
        r = self.install('locked', ok=False)
        self.assertIn('another install', r.stderr)
        self.assertFalse((self.obs / 'plugins' / 'dbml-layout').exists())
        lock.unlink()
        self.install()
        (self.obs / 'plugins' / 'dbml-layout' / '._main.js').write_text('meta')
        run('rollback', '--record', str(self.tmp / 'rec'))
        self.assertFalse((self.obs / 'plugins' / 'dbml-layout').exists())
        self.assertFalse(lock.exists())


if __name__ == '__main__':
    unittest.main(verbosity=2)
