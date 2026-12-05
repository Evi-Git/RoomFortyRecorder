import {
  Dispatch,
  SetStateAction,
  useCallback,
  useEffect,
  useRef,
} from 'react';

/**
 * [RoomFortyRecorder] Shared ref-counted OBS preview pause helper for dialogs,
 * popovers, hover cards, and selects.
 *
 * The native OBS preview window sits above HTML overlays, so overlays hide it
 * while open. Ref-counting ensures that:
 * 1. Closing an overlay restores whatever `previewEnabled` value was active
 *    before the first overlay opened (never forcing preview on when it was off).
 * 2. Closing one overlay while another overlay is still open does not reveal
 *    the native OBS window on top of the remaining overlay.
 */

let openOverlayCount = 0;
let previewBeforeOverlays = true;

/** Reset module state (for unit tests). */
export const resetPreviewOverlayState = () => {
  openOverlayCount = 0;
  previewBeforeOverlays = true;
};

/** Pure state transition used by `usePreviewOverlay`. */
export const applyPreviewOverlayChange = (
  wasOpen: boolean,
  nextOpen: boolean,
  setPreviewEnabled?: Dispatch<SetStateAction<boolean>>,
): boolean => {
  if (nextOpen && !wasOpen) {
    if (!setPreviewEnabled) return false;
    if (openOverlayCount === 0) {
      setPreviewEnabled((prev) => {
        previewBeforeOverlays = prev;
        return false;
      });
    }
    openOverlayCount += 1;
    return true;
  }
  if (!nextOpen && wasOpen) {
    openOverlayCount = Math.max(0, openOverlayCount - 1);
    if (openOverlayCount === 0) {
      setPreviewEnabled?.(previewBeforeOverlays);
    }
    return false;
  }
  return wasOpen;
};

export const usePreviewOverlay = (
  setPreviewEnabled?: Dispatch<SetStateAction<boolean>>,
) => {
  const isOpenRef = useRef(false);
  const setterRef = useRef(setPreviewEnabled);

  useEffect(() => {
    setterRef.current = setPreviewEnabled;
  });

  const setOverlayOpen = useCallback((open: boolean) => {
    isOpenRef.current = applyPreviewOverlayChange(
      isOpenRef.current,
      open,
      setterRef.current,
    );
  }, []);

  useEffect(
    () => () => {
      if (isOpenRef.current) {
        isOpenRef.current = applyPreviewOverlayChange(
          true,
          false,
          setterRef.current,
        );
      }
    },
    [],
  );

  return setOverlayOpen;
};
