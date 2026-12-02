import { Link, useLocation } from 'react-router'
import { WarningCircleIcon } from '@phosphor-icons/react'

import { Button } from '@/components/ui/button'

export default function NotFound() {
  const location = useLocation()
  const isCandidate = location.pathname.startsWith('/candidate')

  return (
    <div className="flex min-h-svh items-center justify-center bg-muted/30 p-4">
      <div className="text-center">
        <WarningCircleIcon className="mx-auto mb-3 size-8 text-muted-foreground" />
        <h1 className="text-lg font-semibold">Page not found</h1>
        <p className="mt-1 text-sm text-muted-foreground">The address may be mistyped, or the page has moved.</p>
        <Button className="mt-4" nativeButton={false} render={<Link to={isCandidate ? '/candidate' : '/admin'} />}>
          {isCandidate ? 'Back to candidate sign-in' : 'Go to dashboard'}
        </Button>
      </div>
    </div>
  )
}
