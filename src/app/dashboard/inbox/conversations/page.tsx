'use client'
import InboxApp from '@/components/inbox/InboxApp'
import DraftButton from '@/components/inbox/DraftButton'

// INBOX-1 — /dashboard/inbox/conversations: the customer messaging inbox (linked from Customer inbox).
export default function ConversationsPage() {
  return (
    <InboxApp
      chatsExtras={{
        renderComposerTools: ({ threadId, setText }) => <DraftButton threadId={threadId} setText={setText} />,
      }}
    />
  )
}
