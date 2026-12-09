import { Link, useParams } from 'react-router'
import { CheckCircleIcon } from '@phosphor-icons/react'

import { CandidateShell } from '@/components/app/candidate-shell'
import { Button } from '@/components/ui/button'
import { getEmployeeSession } from '@/lib/employee-session'

export default function CandidateComplete() {
  const { testId } = useParams<{ testId: string }>()
  const employee = getEmployeeSession() !== null

  return (
    <CandidateShell>
      <div className="rounded-xl border bg-card p-6 text-center shadow-sm">
        <CheckCircleIcon className="mx-auto mb-3 size-10 text-emerald-600 dark:text-emerald-400" weight="fill" />
        <h1 className="text-lg font-semibold">Test submitted</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Your answers for <span className="font-mono font-medium text-foreground">{testId}</span> are saved. You can close this
          window now.
        </p>
        <p className="mt-3 text-xs text-muted-foreground">
          {employee ? 'Your result appears under History in My tests once marking is finished.' : 'The hiring team will contact you about the result.'}
        </p>
        <Button variant="outline" className="mt-5" nativeButton={false} render={<Link to={employee ? '/candidate/employee' : '/candidate'} />}>
          {employee ? 'Back to My tests' : 'Back to sign-in'}
        </Button>
      </div>
    </CandidateShell>
  )
}
