import { formatDateTime } from '@/lib/utils'

/** Candidate portal link with the Test ID filled in. */
export function candidateLink(testId: string): string {
  return `${window.location.origin}/candidate?id=${encodeURIComponent(testId)}`
}

/** "0300-1234567" / "+92 300 1234567" → "923001234567" for wa.me; null if it doesn't look like a phone number. */
export function whatsappNumber(phone: string | null | undefined): string | null {
  if (!phone) return null
  let digits = phone.replace(/\D/g, '')
  if (digits.startsWith('00')) digits = digits.slice(2)
  else if (digits.startsWith('0')) digits = `92${digits.slice(1)}`
  return digits.length >= 10 ? digits : null
}

export function invitationText(test: {
  test_id: string
  title?: string | null
  candidate_name: string
  duration_minutes: number
  available_from?: string | null
  expires_at: string | null
}): string {
  return [
    `Hello ${test.candidate_name},`,
    `Your online test is ready.`,
    test.title ? `Test: ${test.title}` : null,
    `Test ID: ${test.test_id}`,
    `Time allowed: ${test.duration_minutes} minutes`,
    test.available_from ? `Opens: ${formatDateTime(test.available_from)}` : null,
    test.expires_at ? `Start by: ${formatDateTime(test.expires_at)}` : null,
    `Open: ${candidateLink(test.test_id)}`,
  ]
    .filter(Boolean)
    .join('\n')
}

/** wa.me link that opens WhatsApp with the invitation typed out (to the number, or a contact picker). */
export function whatsappUrl(phone: string | null | undefined, text: string): string {
  const number = whatsappNumber(phone)
  return `https://wa.me/${number ?? ''}?text=${encodeURIComponent(text)}`
}
