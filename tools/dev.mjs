#!/usr/bin/env node
/**
 * Starts client and server for development.
 *
 * Shells and tools often export PORT for "the" dev server. Two apps start here, so the game server would take the
 * client's port and the client's proxy (4100) would find nobody. Use `.env` or DEADWOOD_SERVER to change ports.
 */
import { spawn } from 'node:child_process';

const env = { ...process.env };
delete env.PORT;
const child = spawn('pnpm --parallel --filter "./apps/*" run dev', { shell: true, stdio: 'inherit', env });
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal));
child.on('exit', (code) => process.exit(code ?? 0));
