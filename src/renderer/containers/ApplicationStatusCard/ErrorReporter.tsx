import { dateTime } from 'renderer/clock';
import { Phrase } from 'localisation/phrases';
import { getLocalePhrase } from 'localisation/translations';
import type { AppState, ErrorReport } from 'main/types';
import { Button } from 'renderer/components/Button/Button';

/**
 * [RoomFortyRecorder] The crash reports in the status strip's details, with
 * Dismiss (until the app restarts; a new one shows again).
 */
const ErrorReporter = ({
  errorReports,
  language,
  onDismiss,
}: {
  errorReports: ErrorReport[];
  language: AppState['language'];
  onDismiss: () => void;
}) => (
  <div className="flex flex-col gap-y-2">
    <h2 className="text-sm font-semibold">
      {errorReports.length === 1
        ? 'Crash report'
        : `${errorReports.length} crash reports`}
    </h2>
    <p className="text-xs text-foreground">
      {getLocalePhrase(language, Phrase.CrashHappenedText)}
    </p>
    <ul className="text-xs text-foreground list-disc pl-4 max-h-[160px] overflow-y-auto">
      {errorReports.map((report, index) => (
        // Only ever appended to or cleared, and two can share a millisecond.
        <li key={index} className="break-words">
          <span className="font-bold">{dateTime(report.date)}:</span>{' '}
          <code>{report.reason}</code>
        </li>
      ))}
    </ul>
    <Button
      size="sm"
      variant="outline"
      className="w-fit h-7 px-3"
      onClick={onDismiss}
    >
      Dismiss
    </Button>
  </div>
);

export default ErrorReporter;
