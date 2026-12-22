import React, {
  Dispatch,
  SetStateAction,
  useEffect,
  useRef,
  useState,
} from 'react';
import {
  CombatLoggingStatus,
  AppState,
  Pages,
  RecStatus,
  RendererVideo,
} from 'main/types';
import { ConfigurationSchema } from 'config/configSchema';
import { getLocalePhrase } from 'localisation/translations';
import GeneralSettings from './GeneralSettings';
import AppearanceSettings from './AppearanceSettings';
import FlavourSettings from './FlavourSettings';
import AddonSyncSettings from './AddonSyncSettings';
import PVESettings from './PVESettings';
import CloudSettings from './CloudSettings';
import { PageHeader } from './components/PageHeader/PageHeader';
import { ScrollArea } from './components/ScrollArea/ScrollArea';
import LocaleSettings from './LocaleSettings';
import WindowsSettings from './WindowsSettings';
import { Phrase } from 'localisation/phrases';
import ManualSettings from './ManualSettings';
import { SettingsCardId, usePageTarget } from './nav/targets';

interface IProps {
  recorderStatus: RecStatus;
  config: ConfigurationSchema;
  setConfig: Dispatch<SetStateAction<ConfigurationSchema>>;
  appState: AppState;
  setAppState: React.Dispatch<React.SetStateAction<AppState>>;
  combatLoggingStatus: CombatLoggingStatus;
  videoState: RendererVideo[];
}

type SettingsTab = 'application' | 'game' | 'pro';

const SettingsPage: React.FC<IProps> = (props: IProps) => {
  const {
    recorderStatus,
    config,
    setConfig,
    appState,
    setAppState,
    combatLoggingStatus,
    videoState,
  } = props;
  const { language } = appState;
  const [tab, setTab] = useState<SettingsTab>('application');
  // Ctrl+K and Home can open a section directly (nav/targets.ts).
  // A link may name a card to scroll to (a new object each time, so the same
  // link works twice).
  const [landing, setLanding] = useState<{ card: SettingsCardId } | null>(null);
  const addonCardRef = useRef<HTMLDivElement>(null);
  usePageTarget(Pages.Settings, (target) => {
    setTab(target.tab);
    setLanding(target.section ? { card: target.section } : null);
  });
  useEffect(() => {
    if (landing?.card === 'addon') {
      addonCardRef.current?.scrollIntoView({ block: 'start' });
    }
  }, [landing]);

  return (
    <div className="w-full h-full">
      <ScrollArea withScrollIndicators={false} className="h-full">
        <div className="mx-auto flex max-w-[880px] flex-col gap-y-[22px] px-7 py-6 pb-10">
          <PageHeader<SettingsTab>
            title={getLocalePhrase(language, Phrase.SettingsHeading)}
            tabsLabel="Settings sections"
            tab={tab}
            onTab={setTab}
            tabs={[
              {
                key: 'application',
                label: getLocalePhrase(
                  language,
                  Phrase.SettingsPageApplicationHeader,
                ),
              },
              {
                key: 'game',
                label: getLocalePhrase(language, Phrase.SettingsPageGameHeader),
              },
              {
                key: 'pro',
                label: getLocalePhrase(language, Phrase.CloudSettingsLabel),
              },
            ]}
          />

          {tab === 'application' && (
            <>
              <AppearanceSettings />
              <GeneralSettings
                recorderStatus={recorderStatus}
                appState={appState}
              />
              <WindowsSettings
                appState={appState}
                config={config}
                setConfig={setConfig}
              />
              <LocaleSettings
                config={config}
                setConfig={setConfig}
                appState={appState}
                setAppState={setAppState}
              />
            </>
          )}

          {tab === 'game' && (
            <>
              <FlavourSettings
                recorderStatus={recorderStatus}
                config={config}
                setConfig={setConfig}
                appState={appState}
                combatLoggingStatus={combatLoggingStatus}
              />
              {/* The margin keeps the card's top clear of the edge a link scrolls to. */}
              <div
                ref={addonCardRef}
                data-settings-card="addon"
                className="scroll-mt-4"
              >
                <AddonSyncSettings config={config} setConfig={setConfig} />
              </div>
              <PVESettings appState={appState} />
              <ManualSettings
                appState={appState}
                config={config}
                setConfig={setConfig}
              />
            </>
          )}

          {tab === 'pro' && (
            <CloudSettings
              appState={appState}
              config={config}
              setConfig={setConfig}
              videoState={videoState}
            />
          )}
        </div>
      </ScrollArea>
    </div>
  );
};

export default SettingsPage;
