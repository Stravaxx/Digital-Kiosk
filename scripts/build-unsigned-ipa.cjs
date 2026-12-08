#!/usr/bin/env node

const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const repoRoot = path.resolve(__dirname, '..');
const projectDir = path.join(repoRoot, 'clients/flutter-manager');
const appName = 'Runner.app';
const appPath = path.join(
  projectDir,
  'build/ios/archive/Runner.xcarchive/Products/Applications',
  appName,
);
const outputDir = path.join(projectDir, 'build/ios/ipa');
const outputPath = path.join(outputDir, 'digital_kiosk_manager-unsigned.ipa');

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: projectDir,
    stdio: 'inherit',
    ...options,
  });

  if (result.error) {
    throw result.error;
  }
  if (result.signal) {
    throw new Error(`${command} stopped by signal ${result.signal}`);
  }
  if (result.status !== 0) {
    throw new Error(`${command} exited with status ${result.status}`);
  }

  return result;
}

function main() {
  if (process.platform !== 'darwin') {
    throw new Error('Unsigned IPA packaging requires macOS and Xcode.');
  }

  run('flutter', ['build', 'ipa', '--release', '--no-codesign']);

  if (!fs.existsSync(path.join(appPath, 'Info.plist'))) {
    throw new Error(`Flutter iOS archive app bundle was not created: ${appPath}`);
  }

  fs.mkdirSync(outputDir, { recursive: true });
  const stagingDir = fs.mkdtempSync(path.join(outputDir, '.unsigned-ipa-'));

  try {
    const payloadDir = path.join(stagingDir, 'Payload');
    const stagedAppPath = path.join(payloadDir, appName);
    const stagedIpaPath = path.join(stagingDir, path.basename(outputPath));

    fs.mkdirSync(payloadDir);
    fs.cpSync(appPath, stagedAppPath, { recursive: true });
    run('ditto', [
      '-c',
      '-k',
      '--norsrc',
      '--keepParent',
      payloadDir,
      stagedIpaPath,
    ]);

    const listing = run('unzip', ['-Z1', stagedIpaPath], {
      encoding: 'utf8',
      stdio: 'pipe',
    });
    const entries = listing.stdout.split(/\r?\n/);
    if (!entries.includes(`Payload/${appName}/Info.plist`)) {
      throw new Error('The generated IPA does not contain Payload/Runner.app.');
    }
    if (
      entries.some((entry) =>
        entry.split('/').some((part) => part.startsWith('._')) ||
        entry.startsWith('__MACOSX/'),
      )
    ) {
      throw new Error('The generated IPA contains macOS metadata entries.');
    }

    fs.renameSync(stagedIpaPath, outputPath);
  } finally {
    fs.rmSync(stagingDir, { recursive: true, force: true });
  }

  console.log(`Created unsigned IPA: ${outputPath}`);
}

try {
  main();
} catch (error) {
  console.error(`Unable to build unsigned iOS IPA: ${error.message}`);
  process.exitCode = 1;
}
