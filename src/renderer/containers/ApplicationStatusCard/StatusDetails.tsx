/**
 * [RoomFortyRecorder] The status strip's details: the recording in progress,
 * then every current problem, worst first, each with what to do about it.
 */
import { Pages } from 'main/types';
import { Button } from 'renderer/components/Button/Button';
import type { Problem, ProblemInput } from 'renderer/home/model';
import { useGoTo } from 'renderer/nav/goTo';
import { closeStatusDetails } from 'renderer/nav/statusDetails';
import type { RecorderState } from 'renderer/recorder/RecorderContext';
import RecorderDetails from 'renderer/recorder/RecorderDetails';
import { asSignedOut } from 'renderer/sidebarStatus';
import type { useUploadFailures } from 'renderer/useSidebarStatus';
import CloudStatus, { DiscordSignIn } from './CloudStatus';
import ErrorReporter from './ErrorReporter';
import UploadFailureList from './UploadFailureList';

const buttonLabel = (problem: Problem): string => {
  if (problem.action.kind === 'updates') return 'Open Updates';
  if (problem.id === 'addon') return 'Set the WoW folder';
  if (problem.id === 'recorder') return 'Open settings';
  return 'Open Game settings';
};

const StatusDetails = ({
  recorder,
  input,
  problems,
  busy,
  discord,
  uploads,
}: {
  recorder: RecorderState;
  input: ProblemInput;
  problems: Problem[];
  busy: boolean;
  discord: DiscordSignIn;
  uploads: ReturnType<typeof useUploadFailures>;
}) => {
  const goTo = useGoTo();
  const { appState, config, combatLoggingStatus } = recorder;

  const goButton = (problem: Problem) => {
    const { action } = problem;
    if (action.kind === 'details') return null;
    return (
      <Button
        size="sm"
        variant="outline"
        className="w-fit h-7 px-3"
        onClick={() => {
          closeStatusDetails();
          if (action.kind === 'updates') {
            goTo({ page: Pages.Updates });
          } else {
            goTo({
              page: Pages.Settings,
              target: { tab: action.tab, section: action.section },
            });
          }
        }}
      >
        {buttonLabel(problem)}
      </Button>
    );
  };

  const recorderDetails = (
    <div className="flex flex-col gap-y-2">
      <RecorderDetails
        recorderStatus={recorder.recorderStatus}
        error={recorder.error}
        config={config}
        appState={appState}
        combatLoggingStatus={combatLoggingStatus}
      />
    </div>
  );

  const body = (problem: Problem) => {
    switch (problem.id) {
      case 'recorder':
        return (
          <>
            {recorderDetails}
            {goButton(problem)}
          </>
        );
      case 'signin': {
        const signIn = asSignedOut(input.signIn, input.savedName);
        return (
          signIn && (
            <CloudStatus
              signIn={signIn}
              retrying={appState.cloudStatus.signIn.state === 'connecting'}
              language={appState.language}
              discord={discord}
            />
          )
        );
      }
      case 'uploads':
        return (
          <UploadFailureList
            failures={uploads.failures}
            onRetry={uploads.retry}
            onDismiss={uploads.dismiss}
            onDismissAll={uploads.dismissAll}
          />
        );
      case 'crash':
        return (
          <ErrorReporter
            errorReports={recorder.errorReports}
            language={appState.language}
            onDismiss={recorder.dismissErrorReports}
          />
        );
      default:
        return (
          <>
            <h2 className="text-sm font-semibold">{problem.text}</h2>
            {problem.title && (
              <p className="text-xs text-foreground whitespace-pre-line break-words">
                {problem.title}
              </p>
            )}
            {goButton(problem)}
          </>
        );
    }
  };

  return (
    <div className="flex flex-col divide-y divide-panel-line">
      {busy && (
        <section className="py-3 first:pt-0 last:pb-0">
          {recorderDetails}
        </section>
      )}
      {problems.map((problem) => (
        <section
          key={problem.id}
          data-problem={problem.id}
          className="flex flex-col gap-y-2 py-3 first:pt-0 last:pb-0"
        >
          {body(problem)}
        </section>
      ))}
    </div>
  );
};

export default StatusDetails;
