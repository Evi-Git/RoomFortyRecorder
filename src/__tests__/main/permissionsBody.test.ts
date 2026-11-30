import { permissionsBody } from '../../main/permissionsBody';

describe('permissionsBody', () => {
  it('forwards grantOnly when present', () => {
    expect(
      permissionsBody({
        buckets: [{ id: 'raider' }],
        roleMap: { raider: 'raider' },
        grantOnly: { guest: 'member' },
      }),
    ).toEqual({
      buckets: [{ id: 'raider' }],
      roleMap: { raider: 'raider' },
      grantOnly: { guest: 'member' },
    });
  });

  it('keeps an empty grantOnly (clears it)', () => {
    expect(
      permissionsBody({ buckets: [], roleMap: {}, grantOnly: {} }),
    ).toHaveProperty('grantOnly', {});
  });

  it('leaves grantOnly out when not sent', () => {
    const body = permissionsBody({ buckets: [], roleMap: {} });
    expect('grantOnly' in body).toBe(false);
  });
});
