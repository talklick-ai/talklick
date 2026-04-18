import { useParams } from 'react-router-dom';
import { ConversationListPane } from '@/components/chat/ConversationListPane';
import { ConversationView } from '@/components/chat/ConversationView';
import { ResizableSplit } from '@/components/chat/ResizableSplit';

export default function ChatConversation() {
  const { conversationId = '' } = useParams<{ conversationId: string }>();
  return (
    <ResizableSplit
      storageKey="talklick.chat.listWidth"
      defaultWidth={320}
      minWidth={260}
      maxWidth={520}
      left={<ConversationListPane />}
      right={<ConversationView conversationId={conversationId} />}
    />
  );
}
