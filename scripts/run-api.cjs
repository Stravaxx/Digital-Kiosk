const { spawn } = require('node:child_process');
const path = require('node:path');

const nodeExecutable = process.env.npm_node_execpath || process.execPath;
const serverLauncher = path.resolve(__dirname, 'start-server.cjs');
const server = spawn(nodeExecutable, [serverLauncher], {
  cwd: process.cwd(),
  env: process.env,
  stdio: 'inherit'
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => server.kill(signal));
}

server.on('error', (error) => {
  console.error(`Unable to start API server: ${error.message}`);
  process.exitCode = 1;
});

server.on('exit', (code, signal) => {
  process.exitCode = signal ? 1 : (code ?? 1);
});