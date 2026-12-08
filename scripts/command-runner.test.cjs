const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const test = require('node:test');

const repoRoot = path.resolve(__dirname, '..');
const runnerPath = path.join(__dirname, 'command-runner.cjs');
const commandCatalog = require('./commands.json');

function commandEntries(group) {
  return Object.values(group).flatMap((value) =>
    value.command ? [value] : commandEntries(value)
  );
}

test('root npm scripts stay alphabetically sorted', () => {
  const scripts = Object.keys(require('../package.json').scripts);
  assert.deepEqual(scripts, [...scripts].sort());
});

test('catalog command targets exist', () => {
  for (const entry of commandEntries(commandCatalog)) {
    if (entry.command === 'node') {
      assert.ok(fs.existsSync(path.join(repoRoot, entry.args[0])), entry.args[0]);
      continue;
    }

    if (entry.command === 'npm') {
      const prefixIndex = entry.args.indexOf('--prefix');
      const runIndex = entry.args.indexOf('run');
      const clientRoot = path.join(repoRoot, entry.args[prefixIndex + 1]);
      const clientPackage = require(path.join(clientRoot, 'package.json'));
      assert.ok(clientPackage.scripts[entry.args[runIndex + 1]]);
      continue;
    }

    const fileIndex = entry.args.indexOf('-File');
    assert.ok(fileIndex >= 0, `Unexpected command: ${entry.command}`);
    assert.ok(fs.existsSync(path.join(repoRoot, entry.args[fileIndex + 1])));
  }
});

test('lists commands grouped by category', () => {
  const result = spawnSync(process.execPath, [runnerPath, '--list'], {
    encoding: 'utf8'
  });

  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /database backup/);
  assert.match(result.stdout, /flutter build android apk/);
  assert.match(result.stdout, /flutter build ios ipa/);
  assert.match(result.stdout, /player capacitor build android debug/);
});

test('rejects unknown command paths', () => {
  const result = spawnSync(process.execPath, [runnerPath, 'database', 'unknown'], {
    encoding: 'utf8'
  });

  assert.equal(result.status, 1);
  assert.match(result.stderr, /Unknown or incomplete command/);
});
