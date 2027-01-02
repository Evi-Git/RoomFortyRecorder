// [RoomFortyRecorder] Strategy board: a page's map picture.
import React from 'react';
import { ImagePlus, X } from 'lucide-react';
import { Button } from '../components/Button/Button';
import { toast } from '../components/Toast/useToast';
import Spinner from '../components/Spinner/Spinner';
import { friendlyError } from '../friendlyError';
import { uploadPicture } from './api';
import type { Editing } from './editing';
import type { BoardData } from './model';
import { setPage } from './ops';
import { preparePicture } from './picture';

const OLD = 'The guild server needs an update for map pictures.';

/**
 * One upload at a time, for the button, paste and drop. With `data`, a page
 * removed meanwhile is left alone.
 */
export const usePictureUpload = ({
  pageId,
  send,
  data,
}: Pick<Editing, 'pageId' | 'send'> & { data?: BoardData }) => {
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const running = React.useRef(false);
  const alive = React.useRef(true);
  const latest = React.useRef({ send, data });
  React.useEffect(() => {
    latest.current = { send, data };
  });
  React.useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const upload = async (file: Blob) => {
    if (running.current) {
      setError('One picture at a time: wait until this one is uploaded.');
      return;
    }
    running.current = true;
    const target = pageId;
    setBusy(true);
    setError(null);
    let failed: string | null = null;
    try {
      // Goes on when editing ends: `send` keeps to its own guide.
      const { base64 } = await preparePicture(file);
      const r = await uploadPicture(base64);
      if (!r.ok) {
        failed =
          r.status === 404 || r.status === 405 ? OLD : friendlyError(r.error);
      } else if (!latest.current.data || latest.current.data.pages[target]) {
        latest.current.send(setPage(target, 'pic', r.data.pic));
      }
    } catch (e) {
      failed = e instanceof Error ? e.message : String(e);
    } finally {
      running.current = false;
    }
    if (!alive.current) {
      if (failed)
        toast({
          title: "The map picture wasn't added",
          description: failed,
          variant: 'destructive',
        });
      return;
    }
    setBusy(false);
    setError(failed);
  };

  return { busy, error, clearError: () => setError(null), upload };
};

const PictureButtons = ({
  data,
  pageId,
  send,
  upload,
}: Pick<Editing, 'data' | 'pageId' | 'send'> & {
  upload: ReturnType<typeof usePictureUpload>;
}) => {
  const input = React.useRef<HTMLInputElement>(null);
  const page = data.pages[pageId];
  if (!page) return null;
  const others = Object.entries(data.pages).filter(
    ([, p]) => p.phase === page.phase && p.pic !== page.pic,
  );

  return (
    <div className="flex flex-wrap items-center gap-2">
      <input
        ref={input}
        type="file"
        accept="image/*"
        aria-label="Map picture file"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          // The same file can be picked again.
          e.target.value = '';
          if (file) upload.upload(file);
        }}
      />
      <Button
        variant="outline"
        size="xs"
        title="or paste one with Ctrl+V"
        disabled={upload.busy}
        onClick={() => input.current?.click()}
      >
        <ImagePlus size={14} className="mr-1.5" />
        Map picture
      </Button>
      {page.pic && (
        <>
          <Button
            variant="ghost"
            size="xs"
            onClick={() => send(setPage(pageId, 'pic', null))}
          >
            Remove picture
          </Button>
          {others.length > 0 && (
            <Button
              variant="ghost"
              size="xs"
              onClick={() =>
                send(
                  others.flatMap(([id]) =>
                    setPage(id, 'pic', page.pic as string),
                  ),
                )
              }
            >
              Use on every page of this phase
            </Button>
          )}
        </>
      )}
      {upload.busy && <Spinner size={14} label="Uploading…" />}
      {upload.error && (
        <div role="alert" className="flex items-center gap-1">
          <span className="text-[13px] text-error-text">{upload.error}</span>
          <Button
            variant="ghost"
            size="xs"
            aria-label="Close message"
            onClick={upload.clearError}
          >
            <X size={14} />
          </Button>
        </div>
      )}
    </div>
  );
};

export default PictureButtons;
