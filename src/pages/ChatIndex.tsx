import { ChatEmptyState } from '@/components/chat/ChatEmptyState';
import { ConversationListPane } from '@/components/chat/ConversationListPane';
import { ResizableSplit } from '@/components/chat/ResizableSplit';

export default function ChatIndex() {
  return (
    <ResizableSplit
      storageKey="talklick.chat.listWidth"
      defaultWidth={320}
      minWidth={260}
      maxWidth={520}
      left={<ConversationListPane />}
      right={<ChatEmptyState />}
    />
  );
}
