#!/usr/bin/env node

const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const repoRoot = path.resolve(__dirname, '..');
const commandsPath = path.join(__dirname, 'commands.json');
const commands = JSON.parse(fs.readFileSync(commandsPath, 'utf8'));

function listCommands(group = commands, prefix = []) {
  return Object.entries(group)
    .sort(([left], [right]) => left.localeCompare(right))
    .flatMap(([name, value]) => {
      const currentPath = [...prefix, name];
      return value.command
        ? [currentPath.join(' ')]
        : listCommands(value, currentPath);
    });
}

function showUsage() {
  console.log('Usage: npm run commands -- <category> <command> [arguments]');
  console.log('Use `npm run commands` to list available commands.');
}

const requestedPath = process.argv.slice(2);
if (requestedPath.length === 0 || requestedPath[0] === '--list') {
  console.log(listCommands().join('\n'));
  process.exit(0);
}

if (requestedPath[0] === '--help' || requestedPath[0] === '-h') {
  showUsage();
  process.exit(0);
}

let commandDefinition = commands;
let consumed = 0;
while (
  consumed < requestedPath.length &&
  Object.hasOwn(commandDefinition, requestedPath[consumed])
) {
  commandDefinition = commandDefinition[requestedPath[consumed]];
  consumed += 1;
  if (commandDefinition.command) break;
}

if (!commandDefinition.command || !Array.isArray(commandDefinition.args)) {
  console.error(`Unknown or incomplete command: ${requestedPath.slice(0, consumed + 1).join(' ')}`);
  showUsage();
  process.exit(1);
}

let executable = commandDefinition.command;
let args = [...commandDefinition.args, ...requestedPath.slice(consumed)];
if (executable === 'node') {
  executable = process.execPath;
} else if (executable === 'npm' && process.env.npm_execpath) {
  args = [process.env.npm_execpath, ...args];
  executable = process.execPath;
}

const child = spawn(executable, args, {
  cwd: path.resolve(repoRoot, commandDefinition.cwd || '.'),
  stdio: 'inherit'
});

let spawnError;
child.on('error', (error) => {
  spawnError = error;
  console.error(`Unable to start "${executable}": ${error.message}`);
  process.exitCode = 1;
});

child.on('exit', (code, signal) => {
  if (spawnError) return;
  if (signal) {
    console.error(`Command stopped by signal ${signal}.`);
    process.exitCode = 1;
    return;
  }
  process.exitCode = code ?? 1;
});
