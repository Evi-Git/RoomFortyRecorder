/** @jest-environment jsdom */
// A page's name, phase, menu and map picture. Made-up data.
import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { uploadPicture } from '../../../renderer/board/api';
import { BoardData, EMPTY_BOARD } from '../../../renderer/board/model';
import PageFields from '../../../renderer/board/PageFields';
import PageMenu, { AddPage } from '../../../renderer/board/PageMenu';
import PictureButtons, {
  usePictureUpload,
} from '../../../renderer/board/PictureButtons';
import { toast } from '../../../renderer/components/Toast/useToast';
import type { CollabOp } from '../../../renderer/plans/model';

jest.mock('../../../renderer/board/api', () => ({
  uploadPicture: jest.fn(),
}));
jest.mock('../../../renderer/components/Toast/useToast', () => ({
  toast: jest.fn(),
}));
jest.mock('../../../renderer/board/picture', () => ({
  preparePicture: async () => ({ base64: 'AAAA' }),
}));

const page = (pos: number, pic?: string) => ({
  title: '',
  phase: 'Fixture phase',
  pos,
  text: '',
  ...(pic ? { pic } : {}),
});
const guide: BoardData = {
  ...EMPTY_BOARD,
  pages: { pone12345: page(1, 'a.png'), ptwo12345: page(2) },
};

const sent: CollabOp[][] = [];
const send = (ops: CollabOp[]) => sent.push(ops);
beforeEach(() => {
  sent.length = 0;
});

const set = (field: string, value: string, id = 'pone12345') => ({
  op: 'set',
  path: ['pages', id, field],
  value,
});
const input = (name: string) => screen.getByLabelText(name) as HTMLInputElement;
const button = (name: string) =>
  screen.getByRole('button', { name }) as HTMLButtonElement;

describe('PageFields', () => {
  const fields = () =>
    render(<PageFields data={guide} pageId="pone12345" send={send} />);

  it('saves on Enter and blur, and Escape restores', () => {
    fields();
    const name = input('Page name');
    fireEvent.change(name, { target: { value: 'Nope' } });
    fireEvent.keyDown(name, { key: 'Escape' });
    fireEvent.blur(name);
    expect(sent).toEqual([]);
    expect(name.value).toBe('');
    fireEvent.change(name, { target: { value: 'Pull' } });
    fireEvent.keyDown(name, { key: 'Enter' });
    expect(sent).toEqual([[set('title', 'Pull')]]);
  });

  it('moves one page, or renames the whole phase in one send', () => {
    fields();
    const phase = input('Phase');
    fireEvent.change(phase, { target: { value: 'New' } });
    const rename = button('Rename Fixture phase on all 2 pages');
    // Going to the button saves nothing yet.
    fireEvent.blur(phase, { relatedTarget: rename });
    expect(sent).toEqual([]);
    fireEvent.click(rename);
    expect(sent).toEqual([
      [set('phase', 'New'), set('phase', 'New', 'ptwo12345')],
    ]);
    fireEvent.change(phase, { target: { value: 'Own' } });
    fireEvent.blur(phase);
    expect(sent[1]).toEqual([set('phase', 'Own')]);
  });
});

test('a phase whose shared things do not fit is refused, and says so', () => {
  const thing = { kind: 'add', x: 0.5, y: 0.5, z: 1 };
  const items = Object.fromEntries(
    Array.from({ length: 151 }, (_, i) => [
      `ifull${1000 + i}`,
      i < 100
        ? { ...thing, page: 'pone12345' }
        : { ...thing, phase: 'Fixture phase' },
    ]),
  ) as unknown as BoardData['items'];
  const pages = { ...guide.pages, ptwo12345: { ...page(2), phase: 'Other' } };
  render(
    <PageFields
      data={{ ...guide, pages, items }}
      pageId="pone12345"
      send={send}
    />,
  );
  fireEvent.change(input('Phase'), { target: { value: 'Other' } });
  fireEvent.blur(input('Phase'));
  expect(sent.flat()).toEqual([]);
  expect(screen.getByRole('alert').textContent).toContain('at most 150');
});

describe('PageMenu', () => {
  it('asks before deleting and opens the next page', () => {
    const onOpen = jest.fn();
    render(
      <PageMenu data={guide} id="pone12345" send={send} onOpen={onOpen} />,
    );
    fireEvent.click(button('Page menu: Page 1'));
    expect(button('Move up').disabled).toBe(true);
    fireEvent.click(button('Delete'));
    expect(sent).toEqual([]);
    fireEvent.click(button('Delete this page?'));
    expect(sent).toHaveLength(1);
    expect(onOpen).toHaveBeenCalledWith('ptwo12345');
  });

  it('adds pages, up to 40', () => {
    const onOpen = jest.fn();
    const add = (data: BoardData) => (
      <AddPage data={data} after={null} send={send} onOpen={onOpen} />
    );
    const { rerender } = render(add(guide));
    fireEvent.click(button('Add page'));
    expect(onOpen).toHaveBeenCalledWith(expect.stringMatching(/^p/));
    rerender(
      add({
        ...guide,
        pages: Object.fromEntries(
          Array.from({ length: 40 }, (_, i) => [`pfull${100 + i}`, page(i)]),
        ),
      }),
    );
    expect(button('Add page').disabled).toBe(true);
    screen.getByText('A guide holds at most 40 pages.');
  });
});

describe('PictureButtons', () => {
  const Host = ({ pageId }: { pageId: string }) => {
    const upload = usePictureUpload({ pageId, send });
    return (
      <PictureButtons
        data={guide}
        pageId={pageId}
        send={send}
        upload={upload}
      />
    );
  };
  const choose = async () => {
    await act(async () => {
      fireEvent.change(screen.getByLabelText('Map picture file'), {
        target: { files: [new File(['x'], 'a.png', { type: 'image/png' })] },
      });
    });
  };

  it('uploads to the page it was started on', async () => {
    let answer: (v: unknown) => void = () => {};
    (uploadPicture as jest.Mock).mockReturnValue(
      new Promise((done) => {
        answer = done;
      }),
    );
    const { rerender } = render(<Host pageId="pone12345" />);
    await choose();
    screen.getByText('Uploading…');
    rerender(<Host pageId="ptwo12345" />);
    await act(async () => answer({ ok: true, data: { pic: 'b.png' } }));
    expect(sent).toEqual([[set('pic', 'b.png')]]);
  });

  it('goes on when editing ends, and takes one picture at a time', async () => {
    let answer: (v: unknown) => void = () => {};
    (uploadPicture as jest.Mock).mockReturnValue(
      new Promise((done) => {
        answer = done;
      }),
    );
    const { unmount } = render(<Host pageId="pone12345" />);
    await choose();
    await choose();
    expect(screen.getByRole('alert').textContent).toContain('One picture');
    unmount();
    await act(async () => answer({ ok: true, data: { pic: 'b.png' } }));
    expect(sent).toEqual([[set('pic', 'b.png')]]);
  });

  it('says it when an upload fails after editing ended', async () => {
    let answer: (v: unknown) => void = () => {};
    (uploadPicture as jest.Mock).mockReturnValue(
      new Promise((done) => {
        answer = done;
      }),
    );
    const { unmount } = render(<Host pageId="pone12345" />);
    await choose();
    unmount();
    await act(async () => answer({ ok: false, error: 'The disk is full' }));
    expect(toast).toHaveBeenCalledWith(
      expect.objectContaining({
        description: expect.stringContaining('The disk is full'),
      }),
    );
    expect(sent).toEqual([]);
  });

  it('says an old server needs an update', async () => {
    (uploadPicture as jest.Mock).mockResolvedValue({
      ok: false,
      status: 404,
      error: 'Not found',
    });
    render(<Host pageId="ptwo12345" />);
    await choose();
    expect(screen.getByRole('alert').textContent).toContain(
      'needs an update for map pictures',
    );
    fireEvent.click(button('Close message'));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('puts the picture on the rest of the phase, or takes it off', () => {
    render(<Host pageId="pone12345" />);
    fireEvent.click(button('Use on every page of this phase'));
    fireEvent.click(button('Remove picture'));
    expect(sent).toEqual([
      [set('pic', 'a.png', 'ptwo12345')],
      [{ op: 'del', path: ['pages', 'pone12345', 'pic'] }],
    ]);
  });
});
