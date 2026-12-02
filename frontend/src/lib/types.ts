/** Laravel paginated resource collection. */
export interface Page<T> {
  data: T[]
  meta: { total: number; last_page: number; current_page: number; per_page: number }
}

export interface Category {
  id: number
  name: string
  is_active: boolean
  questions_count?: number
  /** Active questions — the most a test can draw from this category. */
  active_questions_count?: number
}

export interface TestProfile {
  id: number
  name: string
  duration_minutes: number
  start_window_hours: number
  pass_percent: number | null
  shuffle_options: boolean
  require_fullscreen: boolean
  categories: { id: number; category_id: number; category_name: string; question_count: number }[]
}

export interface CandidateOption {
  id: number
  name: string
  cnic: string | null
  employee_id?: string | null
  department?: string | null
  designation?: string | null
  email?: string | null
  phone?: string | null
}

export type EmploymentStatus = 'candidate' | 'probation' | 'confirmed' | 'left'

export const EMPLOYMENT_STATUSES: { value: EmploymentStatus; label: string; plural: string }[] = [
  { value: 'candidate', label: 'Candidate', plural: 'Candidates' },
  { value: 'probation', label: 'On probation', plural: 'On probation' },
  { value: 'confirmed', label: 'Confirmed employee', plural: 'Confirmed employees' },
  { value: 'left', label: 'Left', plural: 'Left the company' },
]

export type LeavingReason = 'resigned' | 'terminated' | 'contract_ended' | 'other'

export const LEAVING_REASONS: { value: LeavingReason; label: string }[] = [
  { value: 'resigned', label: 'Resigned' },
  { value: 'terminated', label: 'Terminated' },
  { value: 'contract_ended', label: 'Contract ended' },
  { value: 'other', label: 'Other' },
]

export interface Person {
  id: number
  name: string
  cnic: string | null
  employee_id: string | null
  department: string | null
  designation: string | null
  employment_status: EmploymentStatus
  hired_on: string | null
  confirmed_on: string | null
  left_on: string | null
  leaving_reason: LeavingReason | null
  leaving_remarks: string | null
  email: string | null
  phone: string | null
  cv_path: string | null
  excel_score: number | null
  excel_remarks: string | null
  tests_count?: number
}
