'use client'
import InboxApp from '@/components/inbox/InboxApp'
import DraftButton from '@/components/inbox/DraftButton'
import PipelineTab, { DealFromThread } from '@/components/inbox/PipelineTab'
import FlowsTab from '@/components/inbox/FlowsTab'
import KnowledgeTab from '@/components/inbox/KnowledgeTab'

// INBOX-1 — /dashboard/inbox/conversations: the customer messaging inbox (linked from Customer inbox).
export default function ConversationsPage() {
  return (
    <InboxApp
      extraTabs={[
        { key: 'pipeline', label: 'Pipeline', render: () => <PipelineTab /> },
        { key: 'automations', label: 'Automations', render: () => <FlowsTab /> },
        { key: 'knowledge', label: 'Knowledge', render: () => <KnowledgeTab /> },
      ]}
      chatsExtras={{
        renderComposerTools: ({ threadId, setText }) => <DraftButton threadId={threadId} setText={setText} />,
        renderThreadTools: ({ threadId, customerId, name }) => <DealFromThread threadId={threadId} customerId={customerId} name={name} />,
      }}
    />
  )
}
