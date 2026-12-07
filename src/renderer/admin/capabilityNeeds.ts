/**
 * Capabilities that only work together with another one: the same table as
 * `IMPLIES` in guild-cloud-server/permissions.mjs, which is what the server
 * enforces (permissions.test.mjs checks the two stay equal, so keep one
 * `key: ['needed', ...],` pair per line). `missingNeeds` (admin/model.ts)
 * applies it to a rank's grants.
 */
export const CAPABILITY_NEEDS: Record<string, string[]> = {
  analysisEdit: ['analysisView'],
  watcherManage: ['analysisView'],
  planEditOwn: ['planView'],
  planEditAll: ['planView'],
  rosterEdit: ['rosterView'],
  calendarView: ['rosterView'],
  calendarEdit: ['calendarView', 'rosterView'],
  lootView: ['rosterView'],
  lootEdit: ['lootView', 'rosterView'],
};
