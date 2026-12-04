import { dateTime, shortDate, timeOfDay } from 'renderer/clock';
import { MessageSquare, SendHorizontal, Unplug, X } from 'lucide-react';
import { Textarea } from './components/TextArea/textarea';
import { Button } from './components/Button/Button';
import { RefObject, useEffect, useRef, useState } from 'react';
import { RendererVideo } from 'main/types';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CircularProgress } from '@mui/material';
import { ChatMessageWithId, TChatMessageWithId } from 'types/api';
import { Tooltip } from './components/Tooltip/Tooltip';
import { VideoPlayerRef } from './VideoPlayer';
import { getLocalePhrase, Language } from 'localisation/translations';
import { Phrase } from 'localisation/phrases';
import { z } from 'zod';

const ipc = window.electron.ipcRenderer;

interface IProps {
  video: RendererVideo;
  videoPlayerRef: RefObject<VideoPlayerRef | null>;
  language: Language;
  deletePermissions: boolean;
}

/**
 * A page representing a video category.
 */
const VideoChat = (props: IProps) => {
  const { video, videoPlayerRef, language, deletePermissions } = props;
  const [message, setMessage] = useState<string>('');
  const chatRef = useRef<HTMLDivElement>(null);
  const correlatorRef = useRef<string | null>(null);
  const queryClient = useQueryClient();

  const { data, isPending, error, refetch } = useQuery({
    gcTime: 0, // Always refetch.
    queryKey: ['chats', video.videoName],
    refetchOnWindowFocus: false,
    queryFn: async () => {
      const correlator = await ipc.getOrCreateChatCorrelator(video);
      correlatorRef.current = correlator;
      return ipc.getChatMessages(correlator);
    },
  });

  const addChatMessage = (message: unknown) => {
    let parsed: TChatMessageWithId;

    try {
      parsed = ChatMessageWithId.parse(message);
    } catch (e) {
      console.error('Invalid chat message received', message, e);
      return;
    }

    const { correlator } = parsed;

    if (correlator !== correlatorRef.current) {
      // Websocket update for another video.
      return;
    }

    // Add to the cached query data directly. This triggers a re-render just
    // like updating state does.
    queryClient.setQueryData(
      ['chats', video.videoName],
      (prev: TChatMessageWithId[] | undefined) => {
        const list = prev ?? [];
        if (list.some((m) => m.id === parsed.id)) return list;
        return [...list, parsed].sort((a, b) => a.timestamp - b.timestamp);
      },
    );
  };

  const deleteChatMessage = (id: unknown) => {
    let parsedId: number;

    try {
      parsedId = z.number().parse(id);
    } catch (e) {
      console.error('Invalid delete chat message received', id, e);
      return;
    }

    // Add to the cached query data directly. This triggers a re-render just
    // like updating state does.
    queryClient.setQueryData(
      ['chats', video.videoName],
      (prev: TChatMessageWithId[]) => {
        return prev?.filter((msg) => msg.id !== parsedId) ?? [];
      },
    );
  };

  // The listeners are registered once and always run the handlers of the
  // latest render (they use the current video's query key).
  const latestHandlers = useRef({ addChatMessage, deleteChatMessage, refetch });
  useEffect(() => {
    latestHandlers.current = { addChatMessage, deleteChatMessage, refetch };
  });

  useEffect(() => {
    // We get a websocket message if a new chat is added/deleted.
    // Each subscription is removed on its own: every tab's chat stays
    // mounted, so removeAllListeners would also drop the other tabs' ones.
    const offAdd = ipc.on('displayAddChatMessage', (message) =>
      latestHandlers.current.addChatMessage(message),
    );
    const offDelete = ipc.on('displayDeleteChatMessage', (id) =>
      latestHandlers.current.deleteChatMessage(id),
    );

    // If guild websocket reconnects, refresh the chat in case we missed any messages.
    const offRefresh = ipc.on('refreshChatMessages', () =>
      latestHandlers.current.refetch(),
    );

    return () => {
      offAdd?.();
      offDelete?.();
      offRefresh?.();
    };
  }, []);

  // Scrolls to the bottom of the chat on loading it, or receiving a new message.
  useEffect(() => {
    if (!chatRef.current) return;

    chatRef.current.scrollTo({
      top: chatRef.current.scrollHeight,
      behavior: 'instant',
    });
  }, [data]);

  const handleSendMessage = () => {
    if (message.trim() === '') {
      setMessage('');
      return;
    }

    if (correlatorRef.current === null) {
      console.error('No chat correlator available to send message');
      setMessage('');
      return;
    }

    window.electron.ipcRenderer.postChatMessage(correlatorRef.current, message);
    setMessage('');
  };

  const processMessageContent = (msg: string) => {
    const timestampRegex = /\b(\d{1,2}):(\d{2})\b/g;
    const parts: React.ReactNode[] = [];
    let lastIndex = 0;
    let match;

    while ((match = timestampRegex.exec(msg)) !== null) {
      const [fullMatch, minutes, seconds] = match;
      const index = match.index;

      if (index > lastIndex) {
        parts.push(msg.slice(lastIndex, index)); // text before timestamp
      }

      parts.push(
        <Button
          variant="secondary"
          className="px-1 m-0 h-5"
          size="xs"
          key={index}
          onClick={() => {
            videoPlayerRef.current?.seekAllPlayersTo(
              parseInt(minutes) * 60 + parseInt(seconds),
            );
          }}
        >
          {fullMatch}
        </Button>,
      );

      lastIndex = index + fullMatch.length;
    }

    if (lastIndex < msg.length) {
      parts.push(msg.slice(lastIndex));
    }

    return <div className="pl-2">{parts}</div>;
  };

  const renderChats = () => {
    if (isPending) {
      return (
        <div className="w-full h-full flex items-center justify-center">
          <CircularProgress color="inherit" />
        </div>
      );
    }

    if (error) {
      return (
        <div className="flex flex-col items-center justify-center w-full h-full font-bold">
          <Unplug size={35} className="mx-8 my-2" />
          {getLocalePhrase(props.language, Phrase.ChatErrorLoadingText)}
        </div>
      );
    }

    const now = new Date();

    if (data && data.length > 0) {
      return data.map((chat) => {
        const date = new Date(chat.timestamp);

        const isToday =
          date.getDate() === now.getDate() &&
          date.getMonth() === now.getMonth() &&
          date.getFullYear() === now.getFullYear();

        const formattedDate = isToday ? timeOfDay(date) : shortDate(date);

        return (
          <div key={chat.id} className="mb-2">
            <div className="flex">
              <strong className="text-foreground-lighter mr-1">
                {chat.userName}
              </strong>
              <Tooltip content={dateTime(date)}>
                <span>{formattedDate}</span>
              </Tooltip>
              {deletePermissions && (
                <div className="flex items-center justify-center">
                  <Tooltip
                    content={getLocalePhrase(
                      language,
                      Phrase.ChatDeleteMessageTooltip,
                    )}
                  >
                    <Button
                      variant="ghost"
                      className="mx-1 p-0 w-4 h-4 rounded-sm"
                      aria-label="Delete this chat message"
                      onClick={() => ipc.deleteChatMessage(chat.id)}
                    >
                      <X />
                    </Button>
                  </Tooltip>
                </div>
              )}
            </div>
            {processMessageContent(chat.message)}
          </div>
        );
      });
    }

    return (
      <div className="flex flex-col items-center justify-center w-full h-full font-bold">
        <MessageSquare size={35} className="mx-8 my-2" />
        {getLocalePhrase(props.language, Phrase.ChatNoMessagesText)}
      </div>
    );
  };

  return (
    <>
      <div
        ref={chatRef}
        className="flex-1 overflow-y-auto p-2 text-sm text-foreground 
          bg-background-dark-gradient-to rounded-sm break-words scrollbar-thin"
      >
        {renderChats()}
      </div>
      <div className="text-sm text-foreground flex items-center gap-x-2">
        <Textarea
          className="bg-background-dark-gradient-to rounded-sm 
            border-background-dark-gradient-to flex-1 resize-none
            placeholder:text-foreground  focus-visible:ring-0
            focus-visible:border-background-dark-gradient-to scrollbar-thin py-2"
          placeholder={getLocalePhrase(
            props.language,
            Phrase.ChatTypeMessageText,
          )}
          maxLength={256}
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          onKeyDown={(e) => {
            // Need this to prevent "k" triggering video play/pause while
            // dialog is open and other similar things.
            e.stopPropagation();

            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault(); // stop newline
              handleSendMessage();
            }
          }}
        />
        <div className="flex flex-col items-center gap-x-2">
          <Button
            variant="ghost"
            size="xs"
            onClick={handleSendMessage}
            className="rounded-sm"
            aria-label="Send message"
          >
            <SendHorizontal size={18} />
          </Button>
        </div>
      </div>
    </>
  );
};

export default VideoChat;
