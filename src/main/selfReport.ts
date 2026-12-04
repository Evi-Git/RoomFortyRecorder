// [RoomFortyRecorder] Tells the guild server which character this PC's player
// used (POST /members/me/characters), once per character per app run, so the
// Members list can link characters to people. Never blocks or breaks an
// upload. Pure: the HTTP call is handed in.
import type { SelfCharacter } from 'parsing/selfCharacter';

export type SelfReportBody = {
  guid: string;
  name: string;
  realm: string;
  region?: string;
};

export type SelfReporter = {
  /** Fire and forget; resolves when the attempt is over, never rejects. */
  report(self: SelfCharacter | undefined): Promise<void>;
  /** Forget what was reported this session (sign-out or account change). */
  reset(): void;
};

export const createSelfReporter = (deps: {
  post(body: SelfReportBody): Promise<unknown>;
  log?(message: string): void;
}): SelfReporter => {
  const log = deps.log ?? (() => {});
  // Reported (or in flight) this run.
  const sent = new Set<string>();
  // Refused claims already given one retry this run.
  const retried = new Set<string>();
  // Failures already logged, so a down server logs once per character.
  const warned = new Set<string>();
  // Bumped on reset() so an in-flight failure from the old session can't
  // touch the new session's state.
  let generation = 0;

  return {
    reset() {
      generation += 1;
      sent.clear();
      retried.clear();
      warned.clear();
    },
    async report(self) {
      if (!self || sent.has(self.guid)) return;
      const mine = generation;
      sent.add(self.guid);
      const body: SelfReportBody = {
        guid: self.guid,
        name: self.name,
        realm: self.realm,
        ...(self.region ? { region: self.region } : {}),
      };
      try {
        const answer = await deps.post(body);
        if (mine !== generation) return;
        const result =
          answer && typeof answer === 'object'
            ? (answer as { linked?: unknown; reason?: unknown })
            : null;
        if (
          result?.linked === false &&
          (result.reason === 'claimed' || result.reason === 'manual')
        ) {
          // Allow one retry per app run so the next pull links after an
          // officer reassigns the character in Admin -> Members.
          if (!retried.has(self.guid)) {
            retried.add(self.guid);
            sent.delete(self.guid);
          }
          if (!warned.has(self.guid)) {
            warned.add(self.guid);
            log(
              `[PullDesk] Character ${self.name} was not linked (${result.reason})`,
            );
          }
        }
      } catch (error) {
        if (mine !== generation) return;
        const status = (error as { response?: { status?: unknown } })?.response
          ?.status;
        // An older guild server has no such route: asking again is pointless.
        // Anything else may pass, so the next pull tries again.
        if (status !== 404) sent.delete(self.guid);
        if (!warned.has(self.guid)) {
          warned.add(self.guid);
          log(
            `[PullDesk] Could not report character ${self.name}: ${
              status ?? (error as { code?: unknown })?.code ?? String(error)
            }`,
          );
        }
      }
    },
  };
};
