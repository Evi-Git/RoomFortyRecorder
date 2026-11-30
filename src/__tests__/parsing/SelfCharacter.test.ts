import fs from 'fs';
import path from 'path';
import PullLogCapture, { CapturedPull } from '../../parsing/PullLogCapture';
import { selfFromLine, splitUnitName } from '../../parsing/selfCharacter';

jest.setTimeout(30_000);

const logs = path.join(__dirname, '../../../tests/logs/retail');

const capture = (file: string, edit?: (text: string) => string) => {
  const pulls: CapturedPull[] = [];
  const capturer = new PullLogCapture((pull) => pulls.push(pull));
  let text = fs.readFileSync(path.join(logs, file), 'utf8');
  if (edit) text = edit(text);
  text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .forEach((line) => capturer.onLine(line));
  return pulls;
};

describe('splitUnitName', () => {
  it('splits Name-Realm-Region', () => {
    expect(splitUnitName('Vutar-TwistingNether-EU')).toEqual({
      name: 'Vutar',
      realm: 'TwistingNether',
      region: 'EU',
    });
    expect(splitUnitName("Evipaladin-Zul'jin-US")).toEqual({
      name: 'Evipaladin',
      realm: "Zul'jin",
      region: 'US',
    });
  });

  it('older logs have no region', () => {
    expect(splitUnitName('Alexsmite-TwistingNether')).toEqual({
      name: 'Alexsmite',
      realm: 'TwistingNether',
      region: null,
    });
  });

  it('keeps a hyphen inside the realm', () => {
    expect(splitUnitName('Name-Azjol-Nerub-EU')).toEqual({
      name: 'Name',
      realm: 'Azjol-Nerub',
      region: 'EU',
    });
    expect(splitUnitName('Name-Azjol-Nerub')).toEqual({
      name: 'Name',
      realm: 'Azjol-Nerub',
      region: null,
    });
  });

  it('rejects names without a realm', () => {
    expect(splitUnitName('Nobody')).toBeNull();
    expect(splitUnitName('Nobody-')).toBeNull();
  });
});

describe('selfFromLine', () => {
  const line = (flags: string, guid = 'Player-3674-09579123') =>
    `4/30/2026 20:05:18.8131  SPELL_CAST_SUCCESS,${guid},"Vutar-TwistingNether-EU",${flags},0x80000000,0000000000000000,nil,0x80000000,1,"Spell",0x1`;

  it('needs MINE and PLAYER', () => {
    expect(selfFromLine(line('0x511'))).toEqual({
      guid: 'Player-3674-09579123',
      name: 'Vutar',
      realm: 'TwistingNether',
      region: 'EU',
    });
    expect(selfFromLine(line('0x10511'))?.name).toBe('Vutar');
    // A raid member (not mine), my pet (not a player), a player guid with
    // pet flags.
    expect(selfFromLine(line('0x514'))).toBeUndefined();
    expect(selfFromLine(line('0x1111'))).toBeUndefined();
    expect(selfFromLine(line('0x511', 'Pet-0-1-2-3-4-5'))).toBeUndefined();
  });

  it('ignores lines without a source player', () => {
    expect(
      selfFromLine(
        '3/3 19:04:28.110  COMBATANT_INFO,Player-3674-091C4DBD,0,275,1726,2940',
      ),
    ).toBeUndefined();
    expect(selfFromLine('3/3 19:04:28.110  ZONE_CHANGE,2481,"Raid",15')).toBe(
      undefined,
    );
  });
});

describe('PullLogCapture self', () => {
  it('finds the recorder in a raid log', () => {
    const [pull] = capture('raid_wipe.txt');
    expect(pull.self).toEqual({
      guid: 'Player-3674-05ABF767',
      name: 'Alexsmite',
      realm: 'TwistingNether',
      region: null,
    });
  });

  it('finds the recorder in the holy priest log (Test-button id swapped)', () => {
    const [pull] = capture('raid_holy_priest_angel_death.txt', (t) =>
      t.replace(/(ENCOUNTER_(?:START|END),)9999,/g, '$12539,'),
    );
    expect(pull.self?.guid).toBe('Player-3674-05ABF767');
    expect(pull.self?.name).toBe('Alexsmite');
  });

  it('reads the region from a newer log', () => {
    const [pull] = capture('beloren_boss_hp.txt');
    expect(pull.self).toEqual({
      guid: 'Player-3674-09579123',
      name: 'Vutar',
      realm: 'TwistingNether',
      region: 'EU',
    });
  });

  it("finds the recorder in the Kith'ix calibration log", () => {
    const [pull] = capture('kithix_calibration.txt');
    expect(pull.self).toEqual({
      guid: 'Player-61-0F48D4A4',
      name: 'Evipaladin',
      realm: "Zul'jin",
      region: 'US',
    });
  });

  it('leaves self out when no line is mine', () => {
    const [pull] = capture('beloren_boss_hp.txt', (t) =>
      t.replace(/,0x(?:100)?511,/g, ',0x514,'),
    );
    expect(pull).toBeDefined();
    expect('self' in pull).toBe(false);
  });
});
