/**
 * [RoomFortyRecorder] The PUT /permissions body: `grantOnly` goes along only
 * when the caller sent it (the server keeps its stored one otherwise).
 */
export const permissionsBody = (request: {
  buckets: unknown[];
  roleMap: Record<string, string>;
  grantOnly?: Record<string, string>;
}) => ({
  buckets: request.buckets,
  roleMap: request.roleMap,
  ...(request.grantOnly !== undefined ? { grantOnly: request.grantOnly } : {}),
});
