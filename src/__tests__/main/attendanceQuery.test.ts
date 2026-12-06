import { attendanceQuery } from '../../main/attendanceQuery';

describe('attendanceQuery', () => {
  it('rounds to whole milliseconds', () => {
    expect(attendanceQuery({ from: 1000.4, to: 2000.6 }).toString()).toBe(
      'from=1000&to=2001',
    );
  });
  it('does not pass Infinity or NaN through', () => {
    expect(attendanceQuery({ from: Infinity, to: -Infinity }).toString()).toBe(
      'from=0&to=0',
    );
    expect(attendanceQuery({ from: NaN, to: 'abc' }).toString()).toBe(
      'from=0&to=0',
    );
  });
  it('treats a missing value as 0', () => {
    expect(attendanceQuery({ from: undefined, to: null }).toString()).toBe(
      'from=0&to=0',
    );
  });
});
