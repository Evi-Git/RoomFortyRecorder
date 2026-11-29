import React from 'react';
import type { MetersData } from '../Meters';
import { call } from './api';
import type { Report } from './types';

/**
 * The selected pull's report (and its meters, for the Raid DPS tile).
 * Refetches when the pull is picked, when its summary changes (`summaryKey`,
 * e.g. a note was saved and the server recomputed it) and when `reportTick`
 * is bumped. A stale answer for an earlier pull is dropped.
 */
export const usePullReport = (
  selectedId: string | null,
  summaryKey: string,
) => {
  const [report, setReport] = React.useState<Report | null>(null);
  const [reportError, setReportError] = React.useState('');
  const [pendingId, setPendingId] = React.useState<string | null>(null);
  // The pull's meters, only for the Raid DPS tile (Meters loads its own).
  const [dpsMeters, setDpsMeters] = React.useState<{
    id: string;
    data: MetersData | null;
  } | null>(null);
  const [reportTick, setReportTick] = React.useState(0);

  React.useEffect(() => {
    if (!selectedId) return undefined;
    let cancelled = false;

    call<Report & { pending?: boolean }>({
      action: 'report',
      id: selectedId,
    }).then((response) => {
      if (cancelled) return;
      if (!response.ok) {
        setReportError(response.error);
        setPendingId(null);
        setReport(null);
      } else if (response.data.pending) {
        setReportError('');
        setPendingId(selectedId);
        setReport(null);
      } else {
        setReportError('');
        setPendingId(null);
        setReport(response.data);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [selectedId, summaryKey, reportTick]);

  React.useEffect(() => {
    if (!selectedId) return undefined;
    let cancelled = false;
    call<MetersData>({ action: 'meters', id: selectedId }).then((response) => {
      if (cancelled) return;
      setDpsMeters({
        id: selectedId,
        data: response.ok && response.data.v === 2 ? response.data : null,
      });
    });
    return () => {
      cancelled = true;
    };
  }, [selectedId, reportTick]);

  return {
    report,
    reportError,
    setReportError,
    pendingId,
    dpsMeters,
    reportTick,
    setReportTick,
  };
};
