import { useId, type ReactNode } from 'react';
import { reasonText } from './reason';

/**
 * The hidden text a button points at with aria-describedby (see
 * nameAndReason). Put it next to the button, inside the tooltip's wrapper.
 */
export const DisabledReason = ({
  id,
  name,
  tooltip,
}: {
  id: string;
  name: string;
  tooltip: string;
}) => {
  const text = reasonText(name, tooltip);
  return text ? (
    <span id={id} className="sr-only">
      {text}
    </span>
  ) : null;
};

/**
 * For cell renderers (plain functions, no hooks): gives the children a
 * unique, valid id for the reason text (never built from video names).
 */
export const WithReasonId = ({
  children,
}: {
  children: (id: string) => ReactNode;
}) => <>{children(useId())}</>;
