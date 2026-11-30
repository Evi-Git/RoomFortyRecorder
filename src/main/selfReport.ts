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
};

export const createSelfReporter = (deps: {
  post(body: SelfReportBody): Promise<unknown>;
  log?(message: string): void;
}): SelfReporter => {
  const log = deps.log ?? (() => {});
  // Reported (or in flight) this run.
  const sent = new Set<string>();
  // Failures already logged, so a down server logs once per character.
  const warned = new Set<string>();

  return {
    async report(self) {
      if (!self || sent.has(self.guid)) return;
      sent.add(self.guid);
      const body: SelfReportBody = {
        guid: self.guid,
        name: self.name,
        realm: self.realm,
        ...(self.region ? { region: self.region } : {}),
      };
      try {
        await deps.post(body);
      } catch (error) {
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
