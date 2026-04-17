import { useParams } from 'react-router-dom';
import { ConversationListPane } from '@/components/chat/ConversationListPane';
import { ConversationView } from '@/components/chat/ConversationView';

export default function ChatConversation() {
  const { conversationId = '' } = useParams<{ conversationId: string }>();
  return (
    <div className="flex h-full">
      <ConversationListPane />
      <ConversationView conversationId={conversationId} />
    </div>
  );
}
