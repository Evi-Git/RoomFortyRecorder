const mockGet = jest.fn();
const mockPost = jest.fn();
const mockDelete = jest.fn();
const mockGetSessionToken = jest.fn();

jest.mock('axios', () => ({
  __esModule: true,
  default: {
    get: (...args: unknown[]) => mockGet(...args),
    post: (...args: unknown[]) => mockPost(...args),
    delete: (...args: unknown[]) => mockDelete(...args),
    isAxiosError: () => false,
  },
}));

jest.mock('../../main/secretStore', () => ({
  getSessionToken: () => mockGetSessionToken(),
}));

jest.mock('../../main/cloudService', () => ({
  cloudService: { apiUrl: 'https://guild.example' },
}));

jest.mock('storage/CloudClient', () => ({
  __esModule: true,
  default: { viewAsRole: null },
}));

import LiveViewer from '../../main/LiveViewer';

describe('LiveViewer', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGetSessionToken.mockResolvedValue('tok-123');
    mockDelete.mockResolvedValue({ status: 200 });
  });

  it('replaces whepUrls on list() and clears them when allowed is false', async () => {
    const viewer = new LiveViewer();
    mockGet.mockResolvedValueOnce({
      data: {
        allowed: true,
        streams: [
          {
            name: 'Alice',
            since: null,
            viewers: 1,
            whepUrl: 'https://mtx.example/alice/whep',
          },
        ],
      },
    });
    const first = await viewer.list();
    expect(first.streams).toHaveLength(1);

    // Next list: View-as Guest denies access (allowed: false).
    mockGet.mockResolvedValueOnce({
      data: { allowed: false, streams: [] },
    });
    await viewer.list();

    // Trying to watch Alice now refreshes list() and fails instead of dialing stale URL.
    mockGet.mockResolvedValueOnce({
      data: { allowed: false, streams: [] },
    });
    await expect(viewer.watch('Alice', 'v=0')).rejects.toThrow(
      "Alice isn't live any more.",
    );
    expect(mockPost).not.toHaveBeenCalled();
  });

  it('deletes the superseded WHEP session when rapid watch() calls overlap', async () => {
    const viewer = new LiveViewer();
    mockGet.mockResolvedValue({
      data: {
        allowed: true,
        streams: [
          {
            name: 'Alice',
            since: null,
            viewers: 1,
            whepUrl: 'https://mtx.example/alice/whep',
          },
          {
            name: 'Bob',
            since: null,
            viewers: 1,
            whepUrl: 'https://mtx.example/bob/whep',
          },
        ],
      },
    });
    await viewer.list();

    let resolveAlice!: (v: unknown) => void;
    const alicePost = new Promise((r) => {
      resolveAlice = r;
    });
    mockPost.mockImplementation((url: string) => {
      if (url.includes('alice')) return alicePost;
      return Promise.resolve({
        status: 201,
        headers: { location: '/bob/whep/sess-bob' },
        data: 'answer-bob',
      });
    });

    const pAlice = viewer.watch('Alice', 'offer-a');
    // Allow Alice's watch to reach axios.post.
    await new Promise((r) => setImmediate(r));
    const pBob = viewer.watch('Bob', 'offer-b');
    await expect(pBob).resolves.toBe('answer-bob');

    // Now Alice's slower WHEP 201 returns: it must delete its leaked session,
    // not overwrite Bob's session.
    resolveAlice({
      status: 201,
      headers: { location: '/alice/whep/sess-alice' },
      data: 'answer-alice',
    });
    await expect(pAlice).rejects.toThrow('Watch cancelled');
    expect(mockDelete).toHaveBeenCalledWith(
      'https://mtx.example/alice/whep/sess-alice',
      expect.any(Object),
    );

    // Stopping afterwards tears down Bob's session (not Alice's).
    mockDelete.mockClear();
    await viewer.stop();
    expect(mockDelete).toHaveBeenCalledWith(
      'https://mtx.example/bob/whep/sess-bob',
      expect.any(Object),
    );
  });
});
