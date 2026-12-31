import path from 'path';
import toolkitSoundUrl from '../../main/toolkitSound';

const PACK = path.resolve(
  __dirname,
  '../../../assets/addon-sounds/RoomForty_Sounds',
);

test('only a sound of the pack is read', async () => {
  expect(await toolkitSoundUrl(PACK, 'Alerts/glass-tap.ogg')).toMatch(
    /^data:audio\/ogg;base64,T2dnUw/,
  );
  for (const file of [
    'Alerts/../Index.lua',
    '../manifest.json',
    'Index.lua',
    'Alerts/none.ogg',
    7,
  ])
    expect(await toolkitSoundUrl(PACK, file)).toBeNull();
});

test('a path that only ends up at a real sound is refused too', async () => {
  for (const file of [
    'Alerts/../Alerts/glass-tap.ogg',
    'Voice/../Alerts/glass-tap.ogg',
  ])
    expect(await toolkitSoundUrl(PACK, file)).toBeNull();
});
