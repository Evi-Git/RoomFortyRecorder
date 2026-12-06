// [RoomFortyRecorder] The query string of the Calendar page's attendance
// request (wave 4): `from` and `to` as whole epoch milliseconds. A value that
// isn't a finite number (NaN, Infinity, a string) becomes '0', which the
// server refuses as an empty range, instead of passing 'Infinity' through.
const wholeMs = (value: unknown): string => {
  const n = Number(value);
  return Number.isFinite(n) ? String(Math.round(n)) : '0';
};

export const attendanceQuery = (request: {
  from: unknown;
  to: unknown;
}): URLSearchParams =>
  new URLSearchParams({
    from: wholeMs(request.from),
    to: wholeMs(request.to),
  });
