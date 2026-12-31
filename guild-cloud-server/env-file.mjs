// [RoomFortyRecorder] The server's .env: `NAME=value` lines. What the
// environment already has wins.

import fs from 'node:fs';
import path from 'node:path';

export const loadEnvFile = (dir, env = process.env) => {
  try {
    const contents = fs.readFileSync(path.join(dir, '.env'), 'utf8');
    for (const line of contents.split(/\r?\n/)) {
      const match = /^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line.trim());
      if (!match || match[1] in env) continue;
      env[match[1]] = match[2].replace(/^(['"])(.*)\1$/, '$2');
    }
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
};
