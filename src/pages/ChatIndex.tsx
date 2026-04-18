import { ChatEmptyState } from '@/components/chat/ChatEmptyState';
import { ConversationListPane } from '@/components/chat/ConversationListPane';

export default function ChatIndex() {
  return (
    <div className="flex h-full">
      <ConversationListPane />
      <ChatEmptyState />
    </div>
  );
}
