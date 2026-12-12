import {
  TOAST_DURATION,
  Toast,
  ToastHairline,
  ToastClose,
  ToastDescription,
  ToastProvider,
  ToastTitle,
  ToastViewport,
} from './Toast';
import { useToast } from './useToast';

function Toaster() {
  const { toasts } = useToast();

  return (
    <ToastProvider>
      {toasts.map(
        ({ id, title, description, action, duration, open, ...props }) => {
          return (
            <Toast key={id} duration={duration} open={open} {...props}>
              {/* Unmounts on close so no fresh full-width bar flashes during
                  fade-out, and remounts cleanly if reopened (update({ open: true })). */}
              {open !== false && (
                <ToastHairline duration={duration ?? TOAST_DURATION} />
              )}
              <div className="grid gap-1">
                {title && <ToastTitle>{title}</ToastTitle>}
                {description && (
                  <ToastDescription>{description}</ToastDescription>
                )}
              </div>
              {action}
              <ToastClose />
            </Toast>
          );
        },
      )}
      <ToastViewport />
    </ToastProvider>
  );
}

export default Toaster;
