import { lazy, Suspense } from 'react'
import { Routes, Route } from 'react-router'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { AuthProvider } from '@/context/AuthContext'
import { ThemeProvider } from '@/components/theme-provider'
import { TooltipProvider } from '@/components/ui/tooltip'
import { Toaster } from '@/components/ui/toast'
import ErrorBoundary from '@/components/ErrorBoundary'
import GuestRoute from '@/components/GuestRoute'
import AppLayout from '@/components/app/app-layout'
import { Loading } from '@/components/app/shared'

const Login = lazy(() => import('@/pages/admin/Login'))
const Dashboard = lazy(() => import('@/pages/admin/Dashboard'))
const Categories = lazy(() => import('@/pages/admin/Categories'))
const QuestionBank = lazy(() => import('@/pages/admin/QuestionBank'))
const QuestionForm = lazy(() => import('@/pages/admin/QuestionForm'))
const BulkUpload = lazy(() => import('@/pages/admin/BulkUpload'))
const TestProfileList = lazy(() => import('@/pages/admin/TestProfileList'))
const TestProfileForm = lazy(() => import('@/pages/admin/TestProfileForm'))
const CandidateList = lazy(() => import('@/pages/admin/CandidateList'))
const CandidateForm = lazy(() => import('@/pages/admin/CandidateForm'))
const CandidateDetail = lazy(() => import('@/pages/admin/CandidateDetail'))
const TestCreate = lazy(() => import('@/pages/admin/TestCreate'))
const TestList = lazy(() => import('@/pages/admin/TestList'))
const Marking = lazy(() => import('@/pages/admin/Marking'))
const MarkingDetail = lazy(() => import('@/pages/admin/MarkingDetail'))
const Results = lazy(() => import('@/pages/admin/Results'))
const TestDetail = lazy(() => import('@/pages/admin/TestDetail'))
const Reports = lazy(() => import('@/pages/admin/Reports'))
const Users = lazy(() => import('@/pages/admin/Users'))
const AuditLog = lazy(() => import('@/pages/admin/AuditLog'))
const Lists = lazy(() => import('@/pages/admin/Lists'))
const BulkPeopleUpdate = lazy(() => import('@/pages/admin/BulkPeopleUpdate'))
const BulkIssueTests = lazy(() => import('@/pages/admin/BulkIssueTests'))
const CandidateLogin = lazy(() => import('@/pages/candidate/CandidateLogin'))
const CandidateInstructions = lazy(() => import('@/pages/candidate/CandidateInstructions'))
const CandidateTest = lazy(() => import('@/pages/candidate/CandidateTest'))
const CandidateComplete = lazy(() => import('@/pages/candidate/CandidateComplete'))
const EmployeeHome = lazy(() => import('@/pages/candidate/EmployeeHome'))
const NotFound = lazy(() => import('@/pages/NotFound'))

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      retry: 1,
    },
  },
})

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider storageKey="test-portal-theme">
        <TooltipProvider>
        <Toaster>
          <AuthProvider>
            <ErrorBoundary>
              <Suspense fallback={<Loading />}>
                <Routes>
                  <Route
                    path="/admin/login"
                    element={
                      <GuestRoute>
                        <Login />
                      </GuestRoute>
                    }
                  />
                  <Route
                    path="/admin"
                    element={<AppLayout />}
                  >
                    <Route index element={<Dashboard />} />
                    <Route path="categories" element={<Categories />} />
                    <Route path="questions" element={<QuestionBank />} />
                    <Route path="questions/new" element={<QuestionForm />} />
                    <Route path="questions/:id/edit" element={<QuestionForm />} />
                    <Route path="questions/bulk-upload" element={<BulkUpload />} />
                    <Route path="profiles" element={<TestProfileList />} />
                    <Route path="profiles/new" element={<TestProfileForm />} />
                    <Route path="profiles/:id/edit" element={<TestProfileForm />} />
                    <Route path="candidates" element={<CandidateList />} />
                    <Route path="candidates/new" element={<CandidateForm />} />
                    <Route path="candidates/bulk-update" element={<BulkPeopleUpdate />} />
                    <Route path="candidates/:id" element={<CandidateDetail />} />
                    <Route path="candidates/:id/edit" element={<CandidateForm />} />
                    <Route path="tests" element={<TestList />} />
                    <Route path="tests/new" element={<TestCreate />} />
                    <Route path="tests/bulk" element={<BulkIssueTests />} />
                    <Route path="tests/:id" element={<TestDetail />} />
                    <Route path="marking" element={<Marking />} />
                    <Route path="marking/:id" element={<MarkingDetail />} />
                    <Route path="results" element={<Results />} />
                    <Route path="results/:id" element={<TestDetail />} />
                    <Route path="reports" element={<Reports />} />
                    <Route path="users" element={<Users />} />
                    <Route path="audit-log" element={<AuditLog />} />
                    <Route path="settings/lists" element={<Lists />} />
                  </Route>
                  <Route path="/candidate" element={<CandidateLogin />} />
                  <Route path="/candidate/employee" element={<EmployeeHome />} />
                  <Route path="/candidate/:testId/instructions" element={<CandidateInstructions />} />
                  <Route path="/candidate/:testId/test" element={<CandidateTest />} />
                  <Route path="/candidate/:testId/complete" element={<CandidateComplete />} />
                  <Route path="*" element={<NotFound />} />
                </Routes>
              </Suspense>
            </ErrorBoundary>
          </AuthProvider>
        </Toaster>
        </TooltipProvider>
      </ThemeProvider>
    </QueryClientProvider>
  )
}
