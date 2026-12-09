import * as React from "react"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { CheckIcon, EnvelopeSimpleIcon, LinkIcon, WhatsappLogoIcon } from "@phosphor-icons/react"

import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field, FieldError, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Spinner } from "@/components/ui/spinner"
import { errorMessage } from "@/lib/errors"
import { candidateLink, invitationText, whatsappUrl } from "@/lib/share"
import { toast } from "@/lib/toast"
import { formatDateTime } from "@/lib/utils"
import api from "@/services/api"

export interface ShareableTest {
  id: number
  test_id: string
  candidate_name: string
  duration_minutes: number
  title?: string | null
  available_from?: string | null
  expires_at: string | null
  candidate_email?: string | null
  candidate_phone?: string | null
  invited_at?: string | null
}

/** Hand a Test ID to the candidate: email it (queued), open WhatsApp with the message typed, or copy the link. */
export function ShareTest({ test, size = "sm" }: { test: ShareableTest; size?: "sm" | "default" }) {
  const [emailing, setEmailing] = React.useState(false)
  const [copied, setCopied] = React.useState(false)

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(candidateLink(test.test_id))
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1500)
    } catch {
      toast.error("Could not copy", candidateLink(test.test_id))
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button size={size} variant="outline" onClick={() => setEmailing(true)}>
        <EnvelopeSimpleIcon /> Email
      </Button>
      <Button size={size} variant="outline" nativeButton={false} render={<a href={whatsappUrl(test.candidate_phone, invitationText(test))} target="_blank" rel="noreferrer" />}>
        <WhatsappLogoIcon /> WhatsApp
      </Button>
      <Button size={size} variant="outline" onClick={copyLink}>
        {copied ? <CheckIcon /> : <LinkIcon />} {copied ? "Copied" : "Copy link"}
      </Button>
      {test.invited_at && <span className="text-xs text-muted-foreground">Emailed {formatDateTime(test.invited_at)}</span>}
      {emailing && <EmailDialog test={test} onClose={() => setEmailing(false)} />}
    </div>
  )
}

function EmailDialog({ test, onClose }: { test: ShareableTest; onClose: () => void }) {
  const queryClient = useQueryClient()
  const [email, setEmail] = React.useState(test.candidate_email ?? "")
  const send = useMutation({
    mutationFn: () => api.post(`/tests/${test.id}/send-email`, { email }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["result", String(test.id)] })
      queryClient.invalidateQueries({ queryKey: ["tests"] })
      toast.success("Email on its way", `Sent ${test.test_id} to ${email}.`)
      onClose()
    },
  })

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Email {test.candidate_name} their Test ID</DialogTitle>
          <DialogDescription>
            They get the Test ID, a link that opens the test, the time allowed and the start-by time. A reminder follows a few hours before the start window closes if
            they haven't started.
          </DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            send.mutate()
          }}
        >
          <Field data-invalid={Boolean(send.error)}>
            <FieldLabel htmlFor="share-email">Email</FieldLabel>
            <Input id="share-email" type="email" required autoFocus value={email} onChange={(e) => setEmail(e.target.value)} />
            {send.error && <FieldError>{errorMessage(send.error)}</FieldError>}
          </Field>
          <DialogFooter className="mt-4">
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={send.isPending || !email}>
              {send.isPending && <Spinner />} Send
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
