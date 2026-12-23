// For update-server.test.ps1 (CI only, not installed on the server PC):
//
//   node update-server.test-helper.mjs github <port file>
//       A stand-in for the GitHub API and raw.githubusercontent.com with a few
//       made-up releases, on this PC only. Writes its port to the file.
//   node update-server.test-helper.mjs status <server folder> <storage folder>
//       What the guild server (server-update.mjs) makes of the folder's
//       update-result.json and of the real scheduled task. Never starts it.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { MANIFEST_NAME, buildManifest, sha256 } from '../.github/scripts/server-manifest.mjs';
import { createServerUpdate } from './server-update.mjs';

const LATEST = 'v1.0.1';
const serverOf = (version) => `console.log('server ${version}');\n`;
const commitOf = (version) => sha256(Buffer.from(version)).slice(0, 40);

/** What is wrong with each release; {} is a good one. */
const RELEASES = {
  'v0.9.0': { noList: true },
  'v1.0.0': {},
  'v1.0.1': {},
  'v1.0.2': { served: 'console.log(\'changed after the list was made\');\n' },
  'v1.0.3': { server: 'const = 1;\n' },
  'v1.0.4': { uploader: 'someone' },
  'v1.0.5': { tagAt: 'f'.repeat(40) },
};

const filesOf = (version) => ({
  'server-files.txt': '# made up\nserver.mjs\nextra.txt\n',
  'server.mjs': RELEASES[version].server ?? serverOf(version),
  'extra.txt': `extra ${version}\n`,
});

const answer = (url) => {
  const { pathname } = new URL(url, 'http://localhost');
  const api = /^\/repos\/[^/]+\/[^/]+\/(.+)$/.exec(pathname)?.[1];
  if (api) {
    const version = api === 'releases/latest' ? LATEST : /^(?:releases\/tags|git\/ref\/tags)\/(.+)$/.exec(api)?.[1];
    const versions = Object.keys(RELEASES);
    const asset = versions[Number(/^releases\/assets\/(\d+)$/.exec(api)?.[1]) - 1];
    if (asset) {
      const files = filesOf(asset);
      const listed = ['server.mjs', 'extra.txt'].map((name) => ({ name, bytes: Buffer.from(files[name]) }));
      return { type: 'application/octet-stream', body: buildManifest({ version: asset, commit: commitOf(asset), files: listed }) };
    }
    const release = RELEASES[version];
    if (!release) return null;
    if (api.startsWith('git/')) return { json: { ref: `refs/tags/${version}`, object: { type: 'commit', sha: release.tagAt ?? commitOf(version) } } };
    const assets = [{ id: versions.indexOf(version) + 1, name: MANIFEST_NAME, state: 'uploaded', uploader: { login: release.uploader ?? 'github-actions[bot]' } }];
    return { json: { tag_name: version, draft: false, assets: release.noList ? [] : assets } };
  }
  const raw = /^\/raw\/[^/]+\/[^/]+\/([0-9a-f]{40})\/guild-cloud-server\/([^/]+)$/.exec(pathname);
  const version = raw && Object.keys(RELEASES).find((v) => commitOf(v) === raw[1]);
  const body = version && (raw[2] === 'server.mjs' ? RELEASES[version].served : undefined);
  const file = body ?? (version && filesOf(version)[raw[2]]);
  return file ? { type: 'text/plain; charset=utf-8', body: file } : null;
};

const github = (portFile) => {
  const server = http.createServer((req, res) => {
    const found = answer(req.url);
    res.writeHead(found ? 200 : 404, { 'Content-Type': found?.type ?? 'application/json; charset=utf-8' });
    res.end(found?.body ?? JSON.stringify(found?.json ?? { message: 'Not Found' }));
  });
  server.listen(0, '127.0.0.1', () => fs.writeFileSync(portFile, String(server.address().port)));
};

const status = async (serverDir, storage) => {
  const update = createServerUpdate({
    serverDir,
    storage,
    version: fs.readFileSync(path.join(serverDir, 'SERVER_VERSION'), 'utf8').trim(),
    audit: { append: () => {} },
    activeWork: async () => ({}),
    isOwner: () => true,
  });
  await update.handle({ method: 'GET', headers: {} }, null, {
    json: (_res, _status, { task, result }) => console.log(JSON.stringify({ task, result })),
    fail: (_res, _status, message) => {
      throw new Error(message);
    },
  });
};

const [mode, ...args] = process.argv.slice(2);
if (mode === 'github') github(...args);
else if (mode === 'status') await status(...args);
else throw new Error('Usage: update-server.test-helper.mjs github <port file> | status <server folder> <storage folder>');
