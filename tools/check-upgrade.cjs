'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync, spawn } = require('node:child_process');
const { BASELINE, seed, copyLibrary } = require('../tests/upgrade-fixtures.cjs');

const root = path.resolve(__dirname, '..');
const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'typelight-upgrade-'));

async function phase(name, directory, source) {
  const status = await new Promise((resolve, reject) => {
    const child = spawn(require('electron'), [path.join(root, 'tests/upgrade-runtime.cjs'), name, directory, source],
      { cwd: root, stdio: 'inherit' });
    child.once('error', reject);
    child.once('exit', resolve);
  });
  assert.equal(status, 0, 'Upgrade phase failed: ' + name);
}

async function run() {
  const oldRoot = path.join(temporary, 'Previous application');
  fs.mkdirSync(oldRoot);
  const archive = path.join(temporary, 'previous.tar');
  execFileSync('git', ['archive', '--format=tar', '--output=' + archive, BASELINE], { cwd: root });
  execFileSync('tar', ['-xf', archive, '-C', oldRoot]);
  const oldVersion = JSON.parse(fs.readFileSync(path.join(oldRoot, 'package.json')));
  const currentVersion = JSON.parse(fs.readFileSync(path.join(root, 'package.json')));
  assert.equal(oldVersion.devDependencies.electron, currentVersion.devDependencies.electron,
    'The pinned baseline must use the installed Electron version; verify engine upgrades separately.');
  console.log('Previous application revision: ' + BASELINE);
  const oldData = path.join(temporary, 'Previous library');
  seed(oldData);
  await phase('old', oldData, oldRoot);
  const upgraded = path.join(temporary, 'Upgraded library');
  copyLibrary(oldData, upgraded);
  await phase('upgrade', upgraded, root);
  await phase('reopen', upgraded, root);
  await phase('downgrade', upgraded, oldRoot);
  await phase('reopen', upgraded, root);
  const failed = path.join(temporary, 'Failed first save');
  copyLibrary(oldData, failed);
  await phase('failed-save', failed, root);
  await phase('reopen', failed, root);
  console.log('Upgrade verification passed: old → current → reopen, safe downgrade refusal, failed first save and retry.');
}

run().catch(error => { console.error(error); process.exitCode = 1; })
  .finally(() => fs.rmSync(temporary, { recursive: true, force: true }));
