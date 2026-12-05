import { AppState, AudioSource, AudioSourceType } from 'main/types';
import { Dispatch, SetStateAction, useEffect, useRef, useState } from 'react';
import { configSchema } from 'config/configSchema';
import {
  AppWindow,
  AudioLines,
  MicVocal,
  PlusIcon,
  Speaker,
  Volume1,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { getLocalePhrase } from 'localisation/translations';
import { useSettings, setConfigValues } from './useSettings';
import {
  getAudioSourceChoices,
  getKeyByValue,
  getKeyModifiersString,
  getNextKeyOrMouseEvent,
  getPTTKeyPressEventFromConfig,
} from './rendererutils';
import { PTTKeyPressEvent, UiohookKeyMap } from '../types/KeyTypesUIOHook';
import { EmptyState } from './components/States/States';
import {
  SettingRow,
  settingsButtonClass,
  settingsFieldClass,
  useScopedIds,
} from './components/SettingsCard/SettingsCard';
import Slider from './components/Slider/Slider';
import Switch from './components/Switch/Switch';
import { Input } from './components/Input/Input';
import Progress from './components/Progress/Progress';
import { Button } from './components/Button/Button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from './components/Select/Select';
import {
  ToggleGroup,
  ToggleGroupItem,
} from './components/ToggleGroup/ToggleGroup';

import { ObsListItem } from 'noobs';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from './components/Popover/Popover';
import { Phrase } from 'localisation/phrases';
import {
  audioTrack1,
  audioTrack2,
  audioTrack3,
  audioTrack4,
  audioTrack5,
  audioTrack6,
  defaultAudioTrack,
} from 'main/constants';
import { usePreviewOverlay } from './usePreviewOverlay';

const ipc = window.electron.ipcRenderer;
interface IProps {
  appState: AppState;
  setPreviewEnabled: Dispatch<SetStateAction<boolean>>;
}

const obsAudioTracks = [
  audioTrack1,
  audioTrack2,
  audioTrack3,
  audioTrack4,
  audioTrack5,
  audioTrack6,
];

const AudioSourceControls = (props: IProps) => {
  const { appState, setPreviewEnabled } = props;
  const setOverlayOpen = usePreviewOverlay(setPreviewEnabled);
  const { language } = appState;
  const [config, setConfig] = useSettings();
  const sid = useScopedIds();
  const initialRender = useRef(true);
  const debounceTimer = useRef<NodeJS.Timeout | null>(null);
  const pttInputRef = useRef<HTMLInputElement>(null);

  // Available choices per source.
  const [sourceChoices, setSourceChoices] = useState<
    Record<string, ObsListItem[]>
  >({});

  // Volmeter data.
  const [sourceMagnitude, setSourceMagnitude] = useState<
    Record<string, number>
  >({});

  // Volume popover state. We only allow one to be open at a time.
  const [volumePopoverSourceId, setVolumePopoverSourceId] = useState('');

  // We will block adding new sources if we have a partially
  // configured process source (speakers and mics can both
  // default to "default" so this only effects process sources).
  let sourcesAreFullyDefined = true;

  config.audioSources.forEach((src) => {
    if (!src.device) {
      sourcesAreFullyDefined = false;
    }
  });

  const [pttHotKeyFieldFocused, setPttHotKeyFieldFocused] = useState(false);

  const [pttHotKey, setPttHotKey] = useState<PTTKeyPressEvent>(
    getPTTKeyPressEventFromConfig(config),
  );

  const [localReleaseDelay, setLocalReleaseDelay] = useState(
    config.pushToTalkReleaseDelay,
  );

  const pendingFlush = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (initialRender.current) return undefined;
    if (debounceTimer.current) clearTimeout(debounceTimer.current);

    const payload = {
      pushToTalk: config.pushToTalk,
      pushToTalkKey: config.pushToTalkKey,
      pushToTalkMouseButton: config.pushToTalkMouseButton,
      pushToTalkModifiers: config.pushToTalkModifiers,
      pushToTalkReleaseDelay: config.pushToTalkReleaseDelay,
    };
    const apply = () => {
      pendingFlush.current = null;
      setConfigValues(payload);

      // These parameters require a full audio reconfigure once
      // the config is applied.
      ipc.reconfigureAudio();
    };
    pendingFlush.current = apply;

    debounceTimer.current = setTimeout(() => {
      debounceTimer.current = null;
      apply();
    }, 500);

    return () => {
      if (debounceTimer.current) {
        clearTimeout(debounceTimer.current);
        debounceTimer.current = null;
      }
    };
  }, [
    config.pushToTalk,
    config.pushToTalkKey,
    config.pushToTalkMouseButton,
    config.pushToTalkModifiers,
    config.pushToTalkReleaseDelay,
  ]);

  useEffect(
    () => () => {
      if (debounceTimer.current) {
        clearTimeout(debounceTimer.current);
        debounceTimer.current = null;
      }
      pendingFlush.current?.();
    },
    [],
  );

  useEffect(() => {
    // No reconfigure required for these parameters, we
    // do it via IPC call.
    if (initialRender.current) return;

    setConfigValues({
      audioSources: config.audioSources,
      obsAudioSuppression: config.obsAudioSuppression,
      obsForceMono: config.obsForceMono,
    });
  }, [config.audioSources, config.obsAudioSuppression, config.obsForceMono]);

  useEffect(() => {
    if (initialRender.current || !pttHotKeyFieldFocused) return undefined;
    let cancelled = false;

    const setPushToTalkKey = (event: PTTKeyPressEvent) => {
      setConfig((prevState) => {
        return {
          ...prevState,
          pushToTalkKey: event.keyCode,
          pushToTalkMouseButton: event.mouseButton,
          pushToTalkModifiers: getKeyModifiersString(event),
        };
      });
    };

    const listenNextKeyPress = async () => {
      try {
        const keyPressEvent = await getNextKeyOrMouseEvent();
        if (cancelled) return;
        setPttHotKeyFieldFocused(false);
        if (!keyPressEvent) return;
        setPttHotKey(keyPressEvent);
        setPushToTalkKey(keyPressEvent);
        pttInputRef.current?.blur();
      } catch {
        if (!cancelled) setPttHotKeyFieldFocused(false);
      }
    };

    listenNextKeyPress();
    return () => {
      cancelled = true;
    };
  }, [pttHotKeyFieldFocused, setConfig]);

  useEffect(() => {
    initialRender.current = false;
  }, []);

  const volmeterRefresh = (id: string, magnitude: number) => {
    setSourceMagnitude((prev) => {
      prev[id] = magnitude;
      return { ...prev };
    });
  };

  useEffect(() => {
    const offVolmeter = ipc.on('volmeter', (id: unknown, magnitude: unknown) =>
      volmeterRefresh(id as string, magnitude as number),
    );

    // On initial load we don't know the available choices for existing
    // sources in the config, so retrieve it here.
    const initAudioSourceChoices = async () => {
      const promises = config.audioSources.map(async (s) => ({
        id: s.id,
        choices: await getAudioSourceChoices(s),
      }));

      const choices = await Promise.all(promises);
      const updated: Record<string, ObsListItem[]> = {};

      choices.forEach((choice) => {
        updated[choice.id] = choice.choices;
      });

      setSourceChoices(updated);
    };

    const initAudioSettings = async () => {
      await ipc.audioSettingsOpen();
      await initAudioSourceChoices();
    };

    // Attach the audio devices so volmeter bars show
    // even if WoW is closed.
    initAudioSettings();

    return () => {
      offVolmeter?.();

      // Remove the audio devices so Windows can still sleep on unmounting.
      ipc.audioSettingsClosed();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- mount only: opens the audio devices once and reads the sources saved at that point; later source changes fetch their own choices
  }, []);

  const setForceMono = (checked: boolean) => {
    setConfig((prevState) => {
      return {
        ...prevState,
        obsForceMono: checked,
      };
    });

    ipc.setForceMono(checked);
  };

  const setPushToTalk = (checked: boolean) => {
    setConfig((prevState) => {
      return {
        ...prevState,
        pushToTalk: checked,
      };
    });
  };

  const setAudioSuppression = (checked: boolean) => {
    setConfig((prevState) => {
      return {
        ...prevState,
        obsAudioSuppression: checked,
      };
    });

    ipc.setAudioSuppression(checked);
  };

  const getMonoSwitch = () => {
    return (
      <SettingRow
        label={getLocalePhrase(appState.language, Phrase.MonoInputLabel)}
        help={getLocalePhrase(
          appState.language,
          configSchema.obsForceMono.description,
        )}
        htmlFor={sid('mono')}
      >
        <Switch
          id={sid('mono')}
          checked={config.obsForceMono}
          onCheckedChange={setForceMono}
        />
      </SettingRow>
    );
  };

  const getPushToTalkSwitch = () => {
    return (
      <SettingRow
        label={getLocalePhrase(appState.language, Phrase.PushToTalkLabel)}
        help={getLocalePhrase(
          appState.language,
          configSchema.pushToTalk.description,
        )}
        htmlFor={sid('ptt')}
      >
        <Switch
          id={sid('ptt')}
          checked={config.pushToTalk}
          onCheckedChange={setPushToTalk}
        />
      </SettingRow>
    );
  };

  const getKeyPressEventString = (event: PTTKeyPressEvent) => {
    const keys: string[] = [];

    if (event.altKey) keys.push('Alt');
    if (event.ctrlKey) keys.push('Ctrl');
    if (event.shiftKey) keys.push('Shift');
    if (event.metaKey) keys.push('Win');

    const { keyCode, mouseButton } = event;

    if (keyCode > 0) {
      const key = getKeyByValue(UiohookKeyMap, keyCode);
      if (key !== undefined) keys.push(key);
    } else if (mouseButton > 0) {
      keys.push(
        `${getLocalePhrase(appState.language, Phrase.Mouse)} ${
          event.mouseButton
        }`,
      );
    }

    return keys.join('+');
  };

  const getHotkeyString = () => {
    if (pttHotKeyFieldFocused) {
      return getLocalePhrase(appState.language, Phrase.PressAnyKeyCombination);
    }

    if (pttHotKey !== null) {
      return `${getKeyPressEventString(pttHotKey)} (${getLocalePhrase(
        appState.language,
        Phrase.ClickToRebind,
      )})`;
    }

    return getLocalePhrase(appState.language, Phrase.ClickToBind);
  };

  const getPushToTalkSelect = () => {
    return (
      <SettingRow
        label={getLocalePhrase(appState.language, Phrase.PushToTalkKeyLabel)}
        help={getLocalePhrase(
          appState.language,
          configSchema.pushToTalkKey.description,
        )}
        htmlFor={sid('pttKey')}
      >
        <Input
          id={sid('pttKey')}
          name="pttKey"
          ref={pttInputRef}
          className={`${settingsFieldClass} w-[260px]`}
          value={getHotkeyString()}
          onFocus={() => setPttHotKeyFieldFocused(true)}
          onBlur={() => setPttHotKeyFieldFocused(false)}
          readOnly
        />
      </SettingRow>
    );
  };

  const getAudioSuppressionSwitch = () => {
    return (
      <SettingRow
        label={getLocalePhrase(appState.language, Phrase.AudioSuppressionLabel)}
        help={getLocalePhrase(
          appState.language,
          configSchema.obsAudioSuppression.description,
        )}
        htmlFor={sid('suppress')}
      >
        <Switch
          id={sid('suppress')}
          checked={config.obsAudioSuppression}
          onCheckedChange={setAudioSuppression}
        />
      </SettingRow>
    );
  };

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- mirrors a config value into local editable state
    setLocalReleaseDelay(config.pushToTalkReleaseDelay);
  }, [config.pushToTalkReleaseDelay]);

  const commitReleaseDelay = (newValue: number[]) => {
    const ms = newValue[0];
    if (typeof ms !== 'number') return;
    setConfig((prev) => ({ ...prev, pushToTalkReleaseDelay: ms }));
  };

  const getPushToTalkReleaseDelaySlider = () => (
    <SettingRow
      label={getLocalePhrase(
        appState.language,
        Phrase.PushToTalkReleaseDelayLabel,
      )}
      help={getLocalePhrase(
        appState.language,
        configSchema.pushToTalkReleaseDelay.description,
      )}
      htmlFor={sid('release-delay')}
    >
      <div className="flex h-10 items-center gap-x-2 text-foreground-lighter">
        <Slider
          id={sid('release-delay')}
          key={`release-delay-${config.pushToTalkReleaseDelay}`}
          defaultValue={[config.pushToTalkReleaseDelay]}
          value={[localReleaseDelay]}
          onValueChange={(vals) => setLocalReleaseDelay(vals[0])}
          onValueCommit={commitReleaseDelay}
          min={0}
          max={2000}
          step={1}
          withTooltip={false}
          className="w-[120px]"
        />
        <span className="text-sm text-foreground-lighter tabular-nums min-w-[60px] text-right whitespace-nowrap">
          {localReleaseDelay > 999
            ? `${(localReleaseDelay / 1000).toFixed(2)}s`
            : `${localReleaseDelay} ms`}
        </span>
      </div>
    </SettingRow>
  );

  const setSourceDevice = (src: AudioSource, device: string) => {
    const idx = config.audioSources.indexOf(src);
    if (idx === -1) return;

    const choice = sourceChoices[src.id].find((item) => item.value === device);
    if (!choice) return;

    const clone = [...config.audioSources];
    clone[idx] = { ...src, device, friendly: choice.name };

    setConfig((prev) => ({ ...prev, audioSources: clone }));

    if (src.type === AudioSourceType.PROCESS) {
      ipc.setAudioSourceWindow(src.id, device);
    } else {
      ipc.setAudioSourceDevice(src.id, device);
    }
  };

  const setSourceAudioTracks = (src: AudioSource, values: string[]) => {
    const tracks = values.reduce((mask, value) => mask | Number(value), 0);
    // Keep at least one track assigned to each source.
    if (tracks === 0) return;

    setConfig((prev) => ({
      ...prev,
      audioSources: prev.audioSources.map((source) =>
        source.id === src.id ? { ...source, tracks } : source,
      ),
    }));

    ipc.setAudioSourceTracks(src.id, tracks);
  };

  const renderSourceType = (src: AudioSource) => {
    if (src.type === AudioSourceType.OUTPUT) {
      return (
        <div className="flex justify-center items-center  text-foreground-lighter gap-x-1">
          <Speaker />
        </div>
      );
    }

    if (src.type === AudioSourceType.INPUT) {
      return (
        <div className="flex justify-center items-center text-foreground-lighter gap-x-1">
          <MicVocal />
        </div>
      );
    }

    if (src.type === AudioSourceType.PROCESS) {
      return (
        <div className="flex justify-center items-center text-foreground-lighter gap-x-1">
          <AppWindow />
        </div>
      );
    }
  };

  const renderSourceDeviceSelect = (src: AudioSource) => {
    if (typeof src.device === 'number') {
      // Stupid typeguard. This can't happen.
      return <></>;
    }

    const choices: ObsListItem[] = [];

    if (sourceChoices[src.id]) {
      // Deduplicate on the name field.
      sourceChoices[src.id].forEach((choice) => {
        if (!choices.find((item) => item.name === choice.name)) {
          choices.push(choice);
        }
      });
    }

    const renderSelectItems = () => {
      if (choices.length < 1) {
        return <></>;
      }

      if (typeof src.device === 'number') {
        // Stupid typeguard. This can't happen.
        return <></>;
      }

      const found = choices.find((tt) => tt.value === src.device);

      const items = choices.map((tt) => (
        <SelectItem key={tt.name} value={String(tt.value)}>
          {tt.name}
        </SelectItem>
      ));

      // If we don't find the device currently selected add it so it
      // renders with a warning. Don't do the warning this for process
      // as it's common for the windows to change and we do exe
      // matching anyway.
      if (!found && src.device) {
        const text =
          src.type !== AudioSourceType.PROCESS
            ? `⚠ ${getLocalePhrase(language, Phrase.UnknownDevice)}: ${src.friendly}`
            : src.device;

        items.push(
          <SelectItem key="custom" value={src.device}>
            {text}
          </SelectItem>,
        );
      }

      return items;
    };

    return (
      <Select
        value={src.device}
        onValueChange={(value) => setSourceDevice(src, value)}
        onOpenChange={setOverlayOpen}
      >
        <SelectTrigger className={`${settingsFieldClass} w-[320px]`}>
          <SelectValue
            placeholder={
              src.type !== AudioSourceType.PROCESS
                ? getLocalePhrase(language, Phrase.SelectADevice)
                : getLocalePhrase(language, Phrase.SelectAnApplication)
            }
          />
        </SelectTrigger>
        <SelectContent>{renderSelectItems()}</SelectContent>
      </Select>
    );
  };

  const renderSourceTrackSelect = (src: AudioSource) => {
    const tracks = src.tracks ?? defaultAudioTrack;

    const selectedTracks = obsAudioTracks
      .filter((track) => tracks & track)
      .map(String);

    return (
      <ToggleGroup
        type="multiple"
        variant="outline"
        size="default"
        value={selectedTracks}
        onValueChange={(values) => setSourceAudioTracks(src, values)}
      >
        {obsAudioTracks.map((track, index) => (
          <ToggleGroupItem
            key={track}
            value={String(track)}
            className="h-10 w-10 flex-none px-0 tabular-nums"
          >
            {index + 1}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
    );
  };

  const removeSource = (src: AudioSource) => {
    const idx = config.audioSources.indexOf(src);
    if (idx === -1) return;

    setConfig((prev) => {
      const clone = [...prev.audioSources];
      clone.splice(idx, 1);
      return { ...prev, audioSources: clone };
    });

    setSourceChoices((prev) => {
      const clone = { ...prev };
      delete clone[src.id];
      return clone;
    });

    setSourceMagnitude((prev) => {
      const clone = { ...prev };
      delete clone[src.id];
      return clone;
    });

    setVolumePopoverSourceId('');
    ipc.deleteAudioSource(src.id);
  };

  const renderDeleteSourceButton = (src: AudioSource) => {
    return (
      <Button
        onClick={() => removeSource(src)}
        variant="ghost"
        size="sm"
        aria-label="Remove this audio source"
      >
        <X color="red" opacity={0.5} />
      </Button>
    );
  };

  const toggleVolumePopover = (src: AudioSource, open: boolean) => {
    setVolumePopoverSourceId(open ? src.id : '');
  };

  const renderSourceRow = (src: AudioSource) => {
    const idx = config.audioSources.indexOf(src);
    const val = Math.round(src.volume * 100);
    let icon;

    if (val === 0) {
      icon = <VolumeX />;
    } else if (val < 50) {
      icon = <Volume1 />;
    } else {
      icon = <Volume2 />;
    }

    const magnitude = sourceMagnitude[src.id] ?? 0;

    return (
      <tr key={idx}>
        <td className="px-2">{renderSourceType(src)}</td>
        <td className="px-2">{renderSourceDeviceSelect(src)}</td>
        <td className="px-2">{renderSourceTrackSelect(src)}</td>
        <td className="px-2">
          <div className="relative h-[38px] w-[150px]">
            <Progress
              className="h-full w-full rounded-sm"
              value={100 * magnitude}
            />
            <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
              <AudioLines className="text-foreground-lighter" size={18} />
            </div>
          </div>
        </td>
        <td>
          <Popover
            open={src.id === volumePopoverSourceId}
            onOpenChange={(open) => toggleVolumePopover(src, open)}
          >
            <PopoverTrigger asChild>
              <Button variant="ghost" aria-label="Volume">
                {icon}
              </Button>
            </PopoverTrigger>
            <PopoverContent className="border-bg" side="right" align="center">
              <Slider
                value={[val]}
                max={100}
                step={1}
                onValueChange={(newValue) => {
                  setConfig(() => {
                    const idx = config.audioSources.indexOf(src);
                    if (idx === -1) return config;
                    const newSources = [...config.audioSources];

                    newSources[idx] = {
                      ...newSources[idx],
                      volume: newValue[0] / 100,
                    };

                    return { ...config, audioSources: newSources };
                  });

                  ipc.setAudioSourceVolume(src.id, newValue[0] / 100);
                }}
              />
            </PopoverContent>
          </Popover>
        </td>
        <td>{renderDeleteSourceButton(src)}</td>
      </tr>
    );
  };

  const addSource = async (type: AudioSourceType) => {
    const ids = config.audioSources.map((src) => src.id);
    let idx = 1;

    // Find the next available name.
    while (ids.includes(`WCR Audio Source ${idx}`)) {
      idx++;
    }

    const id = `WCR Audio Source ${idx}`;
    const name = await ipc.createAudioSource(id, type);
    const device = type === AudioSourceType.PROCESS ? undefined : 'default';
    const friendly = device;

    const src: AudioSource = {
      id: name, // Careful to not assume we got the name we asked for.
      type,
      friendly,
      device,
      volume: 1,
      tracks: defaultAudioTrack,
    };

    const choices = await getAudioSourceChoices(src);

    setConfig((prev) => ({
      ...prev,
      audioSources: [...prev.audioSources, src],
    }));

    setSourceChoices((prev) => ({
      ...prev,
      [src.id]: choices,
    }));
  };

  const renderSourceTable = () => {
    return (
      <table className="table-auto w-max">
        <thead>
          <tr className="h-6">
            <th></th>
            <th className="px-2 text-center text-xs font-normal text-foreground">
              {getLocalePhrase(language, Phrase.SourceHeading)}
            </th>
            <th className="px-2 text-center text-xs font-normal text-foreground">
              {getLocalePhrase(language, Phrase.AudioTracksLabel)}
            </th>
            <th></th>
            <th></th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          {config.audioSources.map(renderSourceRow)}
          <tr>
            <td colSpan={6}></td>
          </tr>
        </tbody>
      </table>
    );
  };

  const renderHelpText = () => {
    return (
      <EmptyState>
        {getLocalePhrase(language, Phrase.NoAudioSourcesText)}
      </EmptyState>
    );
  };

  const getSourcesSection = () => {
    return (
      <div className="flex flex-col gap-y-2">
        {config.audioSources.length > 0 && renderSourceTable()}
        {config.audioSources.length < 1 && renderHelpText()}
        <div className="flex gap-2">
          <Button
            onClick={() => addSource(AudioSourceType.OUTPUT)}
            disabled={!sourcesAreFullyDefined}
            variant="ghost"
            className={settingsButtonClass}
          >
            <PlusIcon className="px-0" />
            {getLocalePhrase(language, Phrase.AddSpeakerButtonText)}
          </Button>
          <Button
            onClick={() => addSource(AudioSourceType.INPUT)}
            disabled={!sourcesAreFullyDefined}
            variant="ghost"
            className={settingsButtonClass}
          >
            <PlusIcon className="px-0" />
            {getLocalePhrase(language, Phrase.AddMicrophoneButtonText)}
          </Button>
          <Button
            onClick={() => addSource(AudioSourceType.PROCESS)}
            disabled={!sourcesAreFullyDefined}
            variant="ghost"
            className={settingsButtonClass}
          >
            <PlusIcon className="px-0" />
            {getLocalePhrase(language, Phrase.AddApplicationButtonText)}
          </Button>
        </div>
      </div>
    );
  };

  return (
    <div className="divide-y divide-panel-line">
      <div className="p-[18px]">{getSourcesSection()}</div>
      {getAudioSuppressionSwitch()}
      {getMonoSwitch()}
      {getPushToTalkSwitch()}
      {config.pushToTalk && (
        <>
          {getPushToTalkSelect()}
          {getPushToTalkReleaseDelaySlider()}
        </>
      )}
    </div>
  );
};

export default AudioSourceControls;
