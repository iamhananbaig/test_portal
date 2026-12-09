/**
 * Employee sign-in for the candidate portal (employee ID + CNIC), kept for this browser tab only so
 * going into a test and back returns to "My tests". Cleared on sign-out or when the tab closes.
 */
export interface EmployeeSession {
  employee_id: string
  cnic: string
}

const KEY = 'employee-session'

export function getEmployeeSession(): EmployeeSession | null {
  try {
    const raw = sessionStorage.getItem(KEY)
    const value = raw ? (JSON.parse(raw) as Partial<EmployeeSession>) : null
    return value?.employee_id && value?.cnic ? { employee_id: value.employee_id, cnic: value.cnic } : null
  } catch {
    return null
  }
}

export function setEmployeeSession(session: EmployeeSession): void {
  sessionStorage.setItem(KEY, JSON.stringify(session))
}

export function clearEmployeeSession(): void {
  sessionStorage.removeItem(KEY)
}

/** Where "Back" goes on the candidate screens: "My tests" for a signed-in employee, else sign-in. */
export function candidateHome(): string {
  return getEmployeeSession() ? '/candidate/employee' : '/candidate'
}
