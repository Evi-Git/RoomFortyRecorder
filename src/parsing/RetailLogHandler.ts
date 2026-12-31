import Combatant from '../main/Combatant';

import {
  currentRetailEncounters,
  dungeonEncounters,
  dungeonsByMapId,
  dungeonTimersByMapId,
  instanceDifficulty,
} from '../main/constants';

import LogHandler from './LogHandler';
import ChallengeModeDungeon from '../activitys/ChallengeModeDungeon';

import {
  ChallengeModeTimelineSegment,
  TimelineSegmentType,
} from '../main/keystone';

import { Flavour, PlayerDeathType } from '../main/types';
import LogLine from './LogLine';
import { VideoCategory } from '../types/VideoCategory';
import { isUnitFriendly, isUnitSelf } from './logutils';
import ConfigService from 'config/ConfigService';
import RaidEncounter from 'activitys/RaidEncounter';
import { refreshInstantReplayState } from 'main/util';
import PullDesk from 'main/PullDesk';

/**
 * RetailLogHandler class.
 */
export default class RetailLogHandler extends LogHandler {
  private isPtr = false;

  constructor(logPath: string) {
    super(logPath, 10);

    // [RoomFortyRecorder] Pull desk: copy raid pulls for the guild report.
    this.combatLogWatcher.lineTap = (line: string) =>
      PullDesk.getInstance().onLogLine(line);

    this.combatLogWatcher
      .on('ENCOUNTER_START', (line: LogLine) => {
        this.logProcessQueue.add(async () =>
          this.handleEncounterStartLine(line),
        );
      })
      .on('ENCOUNTER_END', (line: LogLine) => {
        this.logProcessQueue.add(async () => this.handleEncounterEndLine(line));
      })
      .on('SPELL_AURA_APPLIED', (line: LogLine) => {
        this.logProcessQueue.add(async () =>
          this.handleSpellAuraAppliedLine(line),
        );
      })
      .on('SPELL_AURA_REMOVED', (line: LogLine) => {
        this.logProcessQueue.add(async () =>
          this.handleSpellAuraRemovedLine(line),
        );
      })
      .on('UNIT_DIED', (line: LogLine) => {
        this.logProcessQueue.add(async () => this.handleUnitDiedLine(line));
      })
      .on('CHALLENGE_MODE_START', (line: LogLine) => {
        this.logProcessQueue.add(async () =>
          this.handleChallengeModeStartLine(line),
        );
      })
      .on('CHALLENGE_MODE_END', (line: LogLine) => {
        this.logProcessQueue.add(async () =>
          this.handleChallengeModeEndLine(line),
        );
      })
      .on('COMBATANT_INFO', (line: LogLine) => {
        this.logProcessQueue.add(async () =>
          this.handleCombatantInfoLine(line),
        );
      })
      .on('SPELL_CAST_START', (line: LogLine) => {
        this.logProcessQueue.add(async () => this.handleSpellCastStart(line));
      })
      .on('SPELL_CAST_SUCCESS', (line: LogLine) => {
        this.logProcessQueue.add(async () => this.handleSpellCastSuccess(line));
      })
      .on('SPELL_DAMAGE', (line: LogLine) => {
        this.logProcessQueue.add(async () => this.handleSpellDamage(line));
      });
  }

  public setIsPtr() {
    this.isPtr = true;
  }

  private async handleChallengeModeStartLine(line: LogLine) {
    console.debug(
      '[RetailLogHandler] Handling CHALLENGE_MODE_START line:',
      line,
    );

    if (this.isManual()) {
      console.info('[RetailLogHandler] Ignoring line as in manual recording');
      return;
    }

    if (
      LogHandler.activity &&
      LogHandler.activity.category === VideoCategory.MythicPlus
    ) {
      // This can happen if you zone in and out of a key mid pull.
      // If it's a new key, we see a CHALLENGE_MODE_END event first.
      console.info('[RetailLogHandler] Subsequent start event for dungeon');
      return;
    }

    const zoneID = parseInt(line.arg(2), 10);
    const mapID = parseInt(line.arg(3), 10);

    const unknownMap = !Object.prototype.hasOwnProperty.call(
      dungeonsByMapId,
      mapID,
    );

    // A new season's dungeon is recorded too, only without its timers.
    if (unknownMap) {
      console.warn('[RetailLogHandler] Unknown map', mapID);
    }

    const unknownTimer = !Object.prototype.hasOwnProperty.call(
      dungeonTimersByMapId,
      mapID,
    );

    if (unknownTimer) {
      console.warn('[RetailLogHandler] Unknown timer', mapID);
    }

    const startTime = line.date();
    const level = parseInt(line.arg(4), 10);
    const affixes = line.arg(5).map(Number);
    const minLevelToRecord =
      ConfigService.getInstance().get<number>('minKeystoneLevel');

    if (level < minLevelToRecord) {
      console.info('[RetailLogHandler] Ignoring key below recording threshold');
      return;
    }

    const activity = new ChallengeModeDungeon(
      startTime,
      zoneID,
      mapID,
      level,
      affixes,
      Flavour.Retail,
    );

    const initialSegment = new ChallengeModeTimelineSegment(
      TimelineSegmentType.Trash,
      activity.startDate,
      0,
    );

    activity.addTimelineSegment(initialSegment);
    refreshInstantReplayState(activity);
    await LogHandler.startActivity(activity);
  }

  private async handleChallengeModeEndLine(line: LogLine) {
    console.debug('[RetailLogHandler] Handling CHALLENGE_MODE_END line:', line);

    if (this.isManual()) {
      console.info('[RetailLogHandler] Ignoring line as in manual recording');
      return;
    }

    if (!LogHandler.activity) {
      console.error(
        '[RetailLogHandler] Challenge mode stop with no active ChallengeModeDungeon',
      );
      return;
    }

    const challengeModeActivity = LogHandler.activity as ChallengeModeDungeon;
    const endDate = line.date();

    // Need to convert to int here as "0" evaluates to truthy.
    const result = Boolean(parseInt(line.arg(2), 10));

    // The actual log duration of the dungeon, from which keystone upgrade
    // levels can be calculated. This includes player death penalty.
    const CMDuration = parseInt(line.arg(4), 10) / 1000;

    if (result) {
      const overrun = ConfigService.getInstance().get<number>('dungeonOverrun');
      challengeModeActivity.overrun = overrun;
    }

    challengeModeActivity.endChallengeMode(endDate, CMDuration, result);
    await LogHandler.endActivity();
  }

  protected async handleEncounterStartLine(line: LogLine) {
    console.debug('[RetailLogHandler] Handling ENCOUNTER_START line:', line);

    if (this.isManual()) {
      console.info('[RetailLogHandler] Ignoring line as in manual recording');
      return;
    }

    const encounterID = parseInt(line.arg(1), 10);

    // A new dungeon's bosses may not be in our list yet; the difficulty says
    // it's a dungeon too.
    const knownDungeonEncounter =
      Object.prototype.hasOwnProperty.call(dungeonEncounters, encounterID) ||
      instanceDifficulty[parseInt(line.arg(3), 10)]?.partyType === 'party';

    if (!LogHandler.activity && knownDungeonEncounter) {
      // We can hit this branch due to a few cases:
      //   - It's a regular dungeon, we don't record those
      //   - It's a M+ below the recording threshold
      console.info('[RetailLogHandler] Known dungeon encounter and not in M+');
      return;
    }

    if (LogHandler.activity && !knownDungeonEncounter) {
      // Not a known dungeon encounter and in an activity so end the
      // activity so we can start a raid encounter. This can happen
      // if you abandon a key mid-pull and quickly start a raid boss
      // before WCR has realized the M+ is over.
      console.info('[RetailLogHandler] Active M+ but not a dungeon encounter');
      await LogHandler.forceEndActivity();
    }

    if (!LogHandler.activity) {
      const currentRaidOnly = ConfigService.getInstance().get<boolean>(
        'recordCurrentRaidEncountersOnly',
      );

      if (
        !this.isPtr &&
        currentRaidOnly &&
        !currentRetailEncounters.includes(encounterID)
      ) {
        console.warn('[RetailLogHandler] Not a current encounter');
        return;
      }

      const logDifficultyID = parseInt(line.arg(3), 10);
      const difficulty = instanceDifficulty[logDifficultyID];
      if (!difficulty) {
        console.warn(
          '[RetailLogHandler] Ignoring unknown difficulty ID:',
          logDifficultyID,
        );
        return;
      }
      const { difficultyID } = difficulty;
      const orderedDifficulty = ['lfr', 'normal', 'heroic', 'mythic'];

      const minDifficultyToRecord = ConfigService.getInstance()
        .get<string>('minRaidDifficulty')
        .toLowerCase();

      const actualIndex = orderedDifficulty.indexOf(difficultyID);
      const configuredIndex = orderedDifficulty.indexOf(minDifficultyToRecord);

      if (actualIndex < configuredIndex) {
        console.info(
          '[RetailLogHandler] Not recording as threshold not met by',
          actualIndex,
          configuredIndex,
        );
        return;
      }

      await super.handleEncounterStartLine(line, Flavour.Retail);
      return;
    }

    const { category } = LogHandler.activity;
    const isChallengeMode = category === VideoCategory.MythicPlus;

    if (!isChallengeMode) {
      console.error(
        '[RetailLogHandler] Encounter is already in progress and not a ChallengeMode',
      );
      return;
    }

    const activeChallengeMode = LogHandler.activity as ChallengeModeDungeon;
    const eventDate = line.date();

    const segment = new ChallengeModeTimelineSegment(
      TimelineSegmentType.BossEncounter,
      eventDate,
      this.getRelativeTimestampForTimelineSegment(eventDate),
      encounterID,
    );

    activeChallengeMode.addTimelineSegment(segment, eventDate);
    refreshInstantReplayState(activeChallengeMode);

    console.debug(
      `[RetailLogHandler] Starting new boss encounter: ${dungeonEncounters[encounterID]}`,
    );
  }

  protected async handleEncounterEndLine(line: LogLine) {
    console.debug('[RetailLogHandler] Handling ENCOUNTER_END line:', line);

    if (this.isManual()) {
      console.info('[RetailLogHandler] Ignoring line as in manual recording');
      return;
    }

    if (!LogHandler.activity) {
      console.error(
        '[RetailLogHandler] Encounter end event spotted but not in activity',
      );

      return;
    }

    const { category } = LogHandler.activity;
    const isChallengeMode = category === VideoCategory.MythicPlus;

    if (!isChallengeMode) {
      console.debug(
        '[RetailLogHandler] Must be raid encounter, calling super method.',
      );
      await super.handleEncounterEndLine(line);
    } else {
      console.debug('[RetailLogHandler] Challenge mode boss encounter.');
      const activeChallengeMode = LogHandler.activity as ChallengeModeDungeon;
      const eventDate = line.date();
      const result = Boolean(parseInt(line.arg(5), 10));
      const encounterID = parseInt(line.arg(1), 10);
      const { currentSegment } = activeChallengeMode;

      if (currentSegment) {
        currentSegment.result = result;
      }

      const segment = new ChallengeModeTimelineSegment(
        TimelineSegmentType.Trash,
        eventDate,
        this.getRelativeTimestampForTimelineSegment(eventDate),
      );

      // Add a trash segment as the boss encounter ended
      activeChallengeMode.addTimelineSegment(segment, eventDate);
      refreshInstantReplayState(LogHandler.activity);

      console.debug(
        `[RetailLogHandler] Ending boss encounter: ${dungeonEncounters[encounterID]}`,
      );
    }
  }

  private handleCombatantInfoLine(line: LogLine): void {
    console.info('[RetailLogHandler] Handling COMBATANT_INFO line:', line);

    if (this.isManual()) {
      console.info('[RetailLogHandler] Ignoring line as in manual recording');
      return;
    }

    if (!LogHandler.activity) {
      console.warn(
        '[RetailLogHandler] No activity in progress, ignoring COMBATANT_INFO',
      );
      return;
    }

    const GUID = line.arg(1);

    // In Mythic+ we see COMBANTANT_INFO events for each encounter.
    // Don't bother overwriting them if we have them already.
    const combatant = LogHandler.activity.getCombatant(GUID);

    if (combatant && combatant.isFullyDefined()) {
      return;
    }

    const teamID = parseInt(line.arg(2), 10);
    const specID = parseInt(line.arg(25), 10);

    console.info(
      '[RetailLogHandler] Adding combatant from COMBATANT_INFO',
      GUID,
      teamID,
      specID,
    );

    const newCombatant = new Combatant(GUID, teamID, specID);
    LogHandler.activity.addCombatant(newCombatant);
  }

  private handleSpellAuraAppliedLine(line: LogLine) {
    if (!LogHandler.activity || this.isManual()) {
      // Deliberately don't log anything here as we can hit this a lot
      return;
    }

    const srcGUID = line.arg(1);
    const srcFlags = parseInt(line.arg(3), 16);
    const srcNameRealm = line.arg(2);

    // In M+ we may not see COMBATANT_INFO until a boss is pulled. Keep our
    // own combatant so abandoned keys still have usable metadata.
    const allowNew = isUnitSelf(srcFlags);
    this.processCombatant(srcGUID, srcNameRealm, srcFlags, allowNew);

    const id = parseInt(line.arg(9), 10);

    if (id === 211319) {
      // This is the Holy priest "Restitution" debuff being applied, count
      // that as a death (https://www.wowhead.com/spell=211319).
      const deathDate = (line.date().getTime() - 2000) / 1000;
      const activityStartDate = LogHandler.activity.startDate.getTime() / 1000;
      const relativeTime = Math.max(0, deathDate - activityStartDate);

      const playerDeath: PlayerDeathType = {
        name: srcNameRealm,
        specId: 257, // Must be a holy priest.
        date: line.date(),
        timestamp: relativeTime,
        friendly: isUnitFriendly(srcFlags),
      };

      LogHandler.activity.addDeath(playerDeath);
    }

    if (this.isRaid()) {
      const raid = LogHandler.activity as RaidEncounter;
      raid.onSpellAuraApplied(line);
    }
  }

  private handleSpellAuraRemovedLine(line: LogLine) {
    if (this.isRaid()) {
      const raid = LogHandler.activity as RaidEncounter;
      raid.onSpellAuraRemoved(line);
    }
  }

  private handleSpellCastStart(line: LogLine) {
    if (this.isRaid()) {
      const raid = LogHandler.activity as RaidEncounter;
      raid.recordTimelineCast?.(line, 0); // [RoomFortyRecorder] spell timeline
      raid.onSpellCastStart(line);
    }
  }

  private handleSpellCastSuccess(line: LogLine) {
    if (!LogHandler.activity || this.isManual()) return;

    if (this.isRaid()) {
      const raid = LogHandler.activity as RaidEncounter;
      raid.recordTimelineCast?.(line, 1); // [RoomFortyRecorder] spell timeline
      raid.onSpellCastSuccess(line);
    }
  }

  private getRelativeTimestampForTimelineSegment(eventDate: Date) {
    if (!LogHandler.activity) {
      console.error(
        '[RetailLogHandler] getRelativeTimestampForTimelineSegment called but no active activity',
      );

      return 0;
    }

    const activityStartDate = LogHandler.activity.startDate;
    const relativeTime =
      (eventDate.getTime() - activityStartDate.getTime()) / 1000;
    return relativeTime;
  }
}
