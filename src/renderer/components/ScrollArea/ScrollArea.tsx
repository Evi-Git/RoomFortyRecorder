import * as React from 'react';
import * as ScrollAreaPrimitive from '@radix-ui/react-scroll-area';

import { ChevronDown, ChevronUp } from 'lucide-react';
import { cn } from '../utils';

const ScrollBar = React.forwardRef<
  React.ElementRef<typeof ScrollAreaPrimitive.ScrollAreaScrollbar>,
  React.ComponentPropsWithoutRef<typeof ScrollAreaPrimitive.ScrollAreaScrollbar>
>(({ className, orientation = 'vertical', ...props }, ref) => (
  <ScrollAreaPrimitive.ScrollAreaScrollbar
    ref={ref}
    orientation={orientation}
    className={cn(
      'flex touch-none select-none transition-colors',
      orientation === 'vertical' &&
        'h-full w-2 border-l border-l-transparent p-[1px]',
      orientation === 'horizontal' &&
        'h-2 flex-col border-t border-t-transparent p-[1px]',
      className,
    )}
    {...props}
  >
    <ScrollAreaPrimitive.ScrollAreaThumb className="relative flex-1 rounded-full bg-popover" />
  </ScrollAreaPrimitive.ScrollAreaScrollbar>
));
ScrollBar.displayName = ScrollAreaPrimitive.ScrollAreaScrollbar.displayName;

type ScrollIndicatorProps = {
  viewport: HTMLDivElement | undefined;
  scrollabilityIndicatorClasses: string;
};

const ScrollabilityIndicator = ({
  direction,
  scrollabilityIndicatorClasses,
}: {
  direction: 'up' | 'down';
  scrollabilityIndicatorClasses: string;
}) => (
  <div
    className={cn(
      'pointer-events-none absolute left-0 flex h-5 w-full items-center justify-center text-foreground transition-opacity',
      direction === 'down'
        ? 'bottom-0 bg-gradient-to-t from-panel/90 via-panel/50 to-transparent'
        : 'top-0 bg-gradient-to-b from-panel/90 via-panel/50 to-transparent',
      scrollabilityIndicatorClasses,
    )}
  >
    {direction === 'down' ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
  </div>
);

const ScrollUpIndicator = ({
  viewport,
  scrollabilityIndicatorClasses,
}: ScrollIndicatorProps) => {
  const [canScrollUp, setCanScrollUp] = React.useState(false);

  React.useLayoutEffect(() => {
    if (viewport) {
      function handleScroll() {
        // This is mostly to appease TS linter ..
        if (viewport) {
          const canScroll = viewport.scrollTop > 0;
          setCanScrollUp(canScroll);
        }
      }
      handleScroll();
      viewport.addEventListener('scroll', handleScroll);

      return () => viewport?.removeEventListener('scroll', handleScroll);
    }

    return () => {};
  });

  return canScrollUp ? (
    <ScrollabilityIndicator
      direction="up"
      scrollabilityIndicatorClasses={scrollabilityIndicatorClasses}
    />
  ) : null;
};

const ScrollDownIndicator = ({
  viewport,
  scrollabilityIndicatorClasses,
}: ScrollIndicatorProps) => {
  const [canScrollDown, setCanScrollDown] = React.useState(false);

  React.useLayoutEffect(() => {
    if (viewport) {
      function handleScroll() {
        // This is mostly to appease TS linter ..
        if (viewport) {
          const maxScroll = viewport.scrollHeight - viewport.clientHeight;
          const canScroll = Math.ceil(viewport.scrollTop) < maxScroll;
          setCanScrollDown(canScroll);
        }
      }
      handleScroll();
      viewport.addEventListener('scroll', handleScroll);

      return () => viewport?.removeEventListener('scroll', handleScroll);
    }
    return () => {};
  }, [viewport]);

  return canScrollDown ? (
    <ScrollabilityIndicator
      direction="down"
      scrollabilityIndicatorClasses={scrollabilityIndicatorClasses}
    />
  ) : null;
};

type ScrollAreaProps = {
  withScrollIndicators?: boolean;
  scrollabilityIndicatorClasses?: string;
  /** Also render a horizontal scrollbar (wide content scrolls sideways). */
  horizontal?: boolean;
};

const ScrollArea = React.forwardRef<
  React.ElementRef<typeof ScrollAreaPrimitive.Root>,
  React.ComponentPropsWithoutRef<typeof ScrollAreaPrimitive.Root> &
    ScrollAreaProps
>(
  (
    {
      className,
      children,
      withScrollIndicators = true,
      scrollabilityIndicatorClasses = '',
      horizontal = false,
      ...props
    },
    ref,
  ) => {
    const viewportRef = React.useRef<HTMLDivElement>(null);
    const [viewport, setViewport] = React.useState<HTMLDivElement>();

    React.useLayoutEffect(() => {
      if (viewportRef.current) {
        setViewport(viewportRef.current);
      }
    }, [viewportRef]);
    return (
      <ScrollAreaPrimitive.Root
        ref={ref}
        className={cn('relative overflow-hidden', className)}
        {...props}
      >
        <ScrollAreaPrimitive.Viewport
          className="h-full w-full rounded-[inherit]"
          ref={viewportRef}
        >
          {withScrollIndicators && (
            <ScrollUpIndicator
              viewport={viewport}
              scrollabilityIndicatorClasses={scrollabilityIndicatorClasses}
            />
          )}
          {children}
          {withScrollIndicators && (
            <ScrollDownIndicator
              viewport={viewport}
              scrollabilityIndicatorClasses={scrollabilityIndicatorClasses}
            />
          )}
        </ScrollAreaPrimitive.Viewport>
        <ScrollBar />
        {horizontal && <ScrollBar orientation="horizontal" />}
        <ScrollAreaPrimitive.Corner />
      </ScrollAreaPrimitive.Root>
    );
  },
);
ScrollArea.displayName = ScrollAreaPrimitive.Root.displayName;

export { ScrollArea, ScrollBar };
