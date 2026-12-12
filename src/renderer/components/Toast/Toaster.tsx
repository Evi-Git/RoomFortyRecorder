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
              {/* Remounts when a closed toast is reopened (update({ open:
                true })), so the countdown starts over with Radix's timer. */}
              <ToastHairline
                key={open === false ? 'closed' : 'open'}
                duration={duration ?? TOAST_DURATION}
              />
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
