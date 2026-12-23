import { execFileSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { COLORWAYS, COLORWAY_IDS } from 'renderer/theme/colorways';

/**
 * [RoomFortyRecorder] The recruiting web page wears the app's colorways. The
 * guild server can't read the app's TypeScript, so it serves generated copies.
 */
const root = path.resolve(__dirname, '../../../..');
const server = (file: string) => path.join(root, 'guild-cloud-server', file);

describe('recruiting page theme', () => {
  it('recruit-theme.css matches colorways.ts', () => {
    expect(() =>
      execFileSync(
        process.execPath,
        [
          '--experimental-strip-types',
          '--no-warnings',
          path.join(root, 'tools/recruit-theme.mjs'),
          '--check',
        ],
        { stdio: 'pipe' },
      ),
    ).not.toThrow();
  });

  it('offers every colorway under its app name', () => {
    const page = fs.readFileSync(server('recruit-page.html'), 'utf8');
    COLORWAY_IDS.forEach((id) => {
      expect(page).toContain(`['${id}', '${COLORWAYS[id].label}']`);
    });
  });

  it("serves the app's own copy of Inter", () => {
    const app = fs.readFileSync(
      path.join(root, 'assets/fonts/inter-latin-opsz-normal.woff2'),
    );
    expect(fs.readFileSync(server('recruit-inter.woff2')).equals(app)).toBe(
      true,
    );
  });
});
