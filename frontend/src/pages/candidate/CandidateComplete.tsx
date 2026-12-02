import { Link, useParams } from 'react-router'
import { CheckCircleIcon } from '@phosphor-icons/react'

import { CandidateShell } from '@/components/app/candidate-shell'
import { Button } from '@/components/ui/button'

export default function CandidateComplete() {
  const { testId } = useParams<{ testId: string }>()

  return (
    <CandidateShell>
      <div className="rounded-xl border bg-card p-6 text-center shadow-sm">
        <CheckCircleIcon className="mx-auto mb-3 size-10 text-emerald-600 dark:text-emerald-400" weight="fill" />
        <h1 className="text-lg font-semibold">Test submitted</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Your answers for <span className="font-mono font-medium text-foreground">{testId}</span> are saved. You can close this
          window now.
        </p>
        <p className="mt-3 text-xs text-muted-foreground">The hiring team will contact you about the result.</p>
        <Button variant="outline" className="mt-5" nativeButton={false} render={<Link to="/candidate" />}>
          Back to sign-in
        </Button>
      </div>
    </CandidateShell>
  )
}
