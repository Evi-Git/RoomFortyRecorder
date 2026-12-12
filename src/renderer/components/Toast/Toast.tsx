import * as React from 'react';
import * as ToastPrimitives from '@radix-ui/react-toast';
import { cva, type VariantProps } from 'class-variance-authority';
import { X } from 'lucide-react';

import { cn } from '../utils';

/**
 * [RoomFortyRecorder] Atmospheric Glass toasts (spec §6): a glass overlay
 * that slides up 160ms, with a 2px accent hairline counting down its own
 * duration (theme/motion.css `ag-toast`). 4.2 s unless a toast says otherwise.
 */
export const TOAST_DURATION = 4200;

const ToastProvider = ({
  duration = TOAST_DURATION,
  ...props
}: React.ComponentProps<typeof ToastPrimitives.Provider>) => (
  <ToastPrimitives.Provider duration={duration} {...props} />
);

const ToastViewport = React.forwardRef<
  React.ElementRef<typeof ToastPrimitives.Viewport>,
  React.ComponentPropsWithoutRef<typeof ToastPrimitives.Viewport>
>(({ className, ...props }, ref) => {
  const localRef = React.useRef<React.ElementRef<
    typeof ToastPrimitives.Viewport
  > | null>(null);
  const [paused, setPaused] = React.useState(false);

  const setRefs = React.useCallback(
    (node: React.ElementRef<typeof ToastPrimitives.Viewport> | null) => {
      localRef.current = node;
      if (typeof ref === 'function') {
        ref(node);
      } else if (ref) {
        (
          ref as React.MutableRefObject<React.ElementRef<
            typeof ToastPrimitives.Viewport
          > | null>
        ).current = node;
      }
    },
    [ref],
  );

  React.useEffect(() => {
    const el = localRef.current;
    if (!el) return undefined;
    const onPause = () => setPaused(true);
    const onResume = () => setPaused(false);
    el.addEventListener('toast.viewportPause', onPause);
    el.addEventListener('toast.viewportResume', onResume);
    // Radix detaches its window focus listener once the last toast unmounts;
    // clear any stale pause when the window regains focus with no open toasts.
    window.addEventListener('focus', onResume);
    return () => {
      el.removeEventListener('toast.viewportPause', onPause);
      el.removeEventListener('toast.viewportResume', onResume);
      window.removeEventListener('focus', onResume);
    };
  }, []);

  return (
    <ToastPrimitives.Viewport
      ref={setRefs}
      data-paused={paused ? '' : undefined}
      className={cn(
        'ag-toast-viewport fixed bottom-0 right-0 z-[100] flex max-h-screen w-full flex-col gap-y-2.5 p-5 md:max-w-[400px]',
        className,
      )}
      {...props}
    />
  );
});
ToastViewport.displayName = ToastPrimitives.Viewport.displayName;

const toastVariants = cva(
  'ag-toast group pointer-events-auto relative flex w-full flex-col gap-y-3 items-start justify-between overflow-hidden rounded-xl border p-4 pr-9 data-[swipe=cancel]:translate-x-0 data-[swipe=end]:translate-x-[var(--radix-toast-swipe-end-x)] data-[swipe=move]:translate-x-[var(--radix-toast-swipe-move-x)]',
  {
    variants: {
      variant: {
        default: 'glass-overlay border-panel-line text-foreground-lighter',
        destructive:
          'destructive border-destructive bg-destructive text-destructive-foreground shadow-lg',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  },
);

/** The 2px countdown hairline (still at 55% with reduced motion). */
export const ToastHairline = ({ duration }: { duration?: number }) => {
  if (duration === undefined || !Number.isFinite(duration)) return null;
  return (
    <span
      aria-hidden
      className="ag-toast-hairline"
      style={{ '--toast-duration': `${duration}ms` } as React.CSSProperties}
    />
  );
};

const Toast = React.forwardRef<
  React.ElementRef<typeof ToastPrimitives.Root>,
  React.ComponentPropsWithoutRef<typeof ToastPrimitives.Root> &
    VariantProps<typeof toastVariants>
>(({ className, variant, ...props }, ref) => {
  return (
    <ToastPrimitives.Root
      ref={ref}
      className={cn(toastVariants({ variant }), className)}
      {...props}
    />
  );
});
Toast.displayName = ToastPrimitives.Root.displayName;

const ToastAction = React.forwardRef<
  React.ElementRef<typeof ToastPrimitives.Action>,
  React.ComponentPropsWithoutRef<typeof ToastPrimitives.Action>
>(({ className, ...props }, ref) => (
  <ToastPrimitives.Action
    ref={ref}
    className={cn(
      'flex w-full h-8 shrink-0 items-center justify-center rounded-md border border-panel-line bg-panel-raised px-3 text-xs font-medium text-foreground-lighter',
      'transition-colors hover:border-transparent hover:bg-primary hover:text-primary-foreground',
      'focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2',
      'disabled:pointer-events-none disabled:opacity-50',
      'group-[.destructive]:border-transparent group-[.destructive]:bg-destructive-foreground group-[.destructive]:text-destructive group-[.destructive]:hover:bg-destructive-foreground/90 group-[.destructive]:hover:text-destructive group-[.destructive]:focus:ring-destructive-foreground',
      className,
    )}
    {...props}
  />
));
ToastAction.displayName = ToastPrimitives.Action.displayName;

const ToastClose = React.forwardRef<
  React.ElementRef<typeof ToastPrimitives.Close>,
  React.ComponentPropsWithoutRef<typeof ToastPrimitives.Close>
>(({ className, ...props }, ref) => (
  <ToastPrimitives.Close
    ref={ref}
    className={cn(
      'absolute right-2 top-2 rounded-md p-1 text-foreground opacity-0 transition-opacity hover:text-foreground-lighter focus:opacity-100 focus:outline-none focus:ring-2 focus:ring-brand group-hover:opacity-100 group-[.destructive]:text-destructive-foreground group-[.destructive]:focus:ring-destructive-foreground',
      className,
    )}
    toast-close=""
    aria-label="Close"
    {...props}
  >
    <X className="h-4 w-4" />
  </ToastPrimitives.Close>
));
ToastClose.displayName = ToastPrimitives.Close.displayName;

const ToastTitle = React.forwardRef<
  React.ElementRef<typeof ToastPrimitives.Title>,
  React.ComponentPropsWithoutRef<typeof ToastPrimitives.Title>
>(({ className, ...props }, ref) => (
  <ToastPrimitives.Title
    ref={ref}
    className={cn('text-sm font-semibold', className)}
    {...props}
  />
));
ToastTitle.displayName = ToastPrimitives.Title.displayName;

const ToastDescription = React.forwardRef<
  React.ElementRef<typeof ToastPrimitives.Description>,
  React.ComponentPropsWithoutRef<typeof ToastPrimitives.Description>
>(({ className, ...props }, ref) => (
  <ToastPrimitives.Description
    ref={ref}
    className={cn(
      'text-sm text-foreground group-[.destructive]:text-destructive-foreground',
      className,
    )}
    {...props}
  />
));
ToastDescription.displayName = ToastPrimitives.Description.displayName;

type ToastProps = React.ComponentPropsWithoutRef<typeof Toast>;

type ToastActionElement = React.ReactElement<typeof ToastAction>;

export {
  type ToastProps,
  type ToastActionElement,
  ToastProvider,
  ToastViewport,
  Toast,
  ToastTitle,
  ToastDescription,
  ToastClose,
  ToastAction,
};
