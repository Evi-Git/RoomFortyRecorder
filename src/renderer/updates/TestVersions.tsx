import { useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import type { TestVersionAnswer } from 'main/AppUpdater';
import { Button } from '../components/Button/Button';
import {
  SettingRow,
  settingsButtonClass,
  useScopedIds,
} from '../components/SettingsCard/SettingsCard';
import Switch from '../components/Switch/Switch';
import { local, PREF } from '../prefs';
import { usePermissions } from '../usePermissions';
import { downloadTestVersion, useAppUpdate } from './store';

const describe = (answer: TestVersionAnswer | null): string => {
  if (!answer) return 'Looking…';
  if (!answer.ok) {
    return "Couldn't look for test versions. Check for updates tries again.";
  }
  return answer.version
    ? 'Not published yet: only you are offered it.'
    : 'There is no newer test version.';
};

/**
 * [RoomFortyRecorder] The owner's switch for test versions, and the one on
 * offer. It only downloads on a click; "Restart to update" above installs it.
 */
const TestVersions = () => {
  const perms = usePermissions();
  const owner = Boolean(perms?.owner && !perms.viewAs);
  const { status, ready } = useAppUpdate();
  const sid = useScopedIds();
  const [on, setOn] = useState(() =>
    local.getFlag(PREF.updatesTestVersions, false),
  );
  const [answer, setAnswer] = useState<TestVersionAnswer | null>(null);

  const offered = owner && on;
  const working =
    ready || status.state === 'checking' || status.state === 'downloading';

  // Also after every check, so "Check for updates" looks here too.
  useEffect(() => {
    if (!offered || working) return undefined;
    let live = true;
    window.electron.ipcRenderer
      .invoke('findTestVersion', [])
      .catch(() => ({ ok: false }))
      .then((found: unknown) => {
        if (live) setAnswer(found as TestVersionAnswer);
      });
    return () => {
      live = false;
    };
  }, [offered, working]);

  if (!owner) return null;
  const version = answer?.ok ? answer.version : null;

  return (
    <>
      <SettingRow
        label="Offer me test versions"
        htmlFor={sid('test-versions')}
        help="New versions to try before the guild gets them. Only you see this, and only on this PC."
      >
        <Switch
          id={sid('test-versions')}
          checked={on}
          onCheckedChange={(next) => {
            local.setFlag(PREF.updatesTestVersions, next);
            setAnswer(null);
            setOn(next);
          }}
        />
      </SettingRow>
      {on && !working && (
        <SettingRow
          label={version ? `Test version v${version}` : 'Test version'}
          help={<span role="status">{describe(answer)}</span>}
        >
          {version && (
            <Button
              variant="outline"
              size="xs"
              className={`${settingsButtonClass} gap-1.5`}
              onClick={downloadTestVersion}
            >
              <Download size={13} aria-hidden="true" />
              Download
            </Button>
          )}
        </SettingRow>
      )}
    </>
  );
};

export default TestVersions;
