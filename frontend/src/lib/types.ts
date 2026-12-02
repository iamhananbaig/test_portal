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
  categories: { id: number; category_id: number; category_name: string; question_count: number }[]
}

export interface CandidateOption {
  id: number
  name: string
  cnic: string
}
