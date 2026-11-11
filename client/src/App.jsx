import { lazy, Suspense, useEffect, useState } from "react";
import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import { LoginPage, ForgotPasswordPage, ResetPasswordPage } from "./pages/auth/AuthPages";
import HomePage from "./pages/HomePage";
import { AdminRoute, ProtectedRoute, RoleRoute } from "./app/routeGuards";
import "./App.css";
import "./pages/courseOffering.css";
import "./frontendTheme.css";
import "./workspace.css";
import "./pages/auth/auth.css";
import "./portalShell.css";
import "./workspaceDensity.css";
import WorkspaceLayout from "./components/WorkspaceLayout";
import RouteErrorBoundary from "./components/RouteErrorBoundary";
import { useAuth } from "./context/useAuth";

// Download each workspace only when needed; preserve all established routes.
const CourseOfferingListPage = lazy(() => import("./pages/CourseOfferingListPage"));
const NotificationsPage = lazy(() => import("./pages/NotificationsPage"));
const CourseOfferingFormPage = lazy(() => import("./pages/CourseOfferingFormPage"));
const CourseOfferingDetailPage = lazy(() => import("./pages/CourseOfferingDetailPage"));
const AcademicTermsPage = lazy(() => import("./pages/AcademicTermsPage"));
const CourseCataloguePage = lazy(() => import("./pages/CourseCataloguePage"));
const AdvisingStudentsPage = lazy(() => import("./pages/AdvisingStudentsPage"));
const SlotChangeRequestsPage = lazy(() => import("./pages/SlotChangeRequestsPage"));
const AdvisingStudentDetailPage = lazy(() => import("./pages/AdvisingStudentDetailPage"));
const AcademicHistoryPage = lazy(() => import("./pages/AcademicHistoryPage"));
const WalletPage = lazy(() => import("./pages/WalletPage"));
const ExtraHoursSettlementChoicePage = lazy(() => import("./pages/ExtraHoursSettlementChoicePage"));
const CoordinatorStudentsPage = lazy(() => import("./pages/CoordinatorStudentsPage"));
const AdvisorMembershipPage = lazy(() => import("./pages/AdvisorMembershipPage"));
const CoordinatorExtraHoursRequestsPage = lazy(() => import("./pages/CoordinatorExtraHoursRequestsPage"));
const CoordinatorMandatoryRemovalRequestsPage = lazy(() => import("./pages/CoordinatorMandatoryRemovalRequestsPage"));
const BachelorCataloguePage = lazy(() => import("./pages/BachelorCataloguePage"));
const BachelorOfferingsPage = lazy(() => import("./pages/BachelorOfferingsPage"));
const StandardScheduleListPage = lazy(() => import("./pages/StandardScheduleListPage"));
const StandardScheduleFormPage = lazy(() => import("./pages/StandardScheduleFormPage"));
const SchedulePage = lazy(() => import("./pages/SchedulePage"));
const EligibleSwapGroupsPage = lazy(() => import("./pages/EligibleSwapGroupsPage"));
const SwapRequestsPage = lazy(() => import("./pages/SwapRequestsPage"));
const SchedulingPreferencesPage = lazy(() => import("./pages/SchedulingPreferencesPage"));
const ProfilePage = lazy(() => import("./pages/ProfilePage"));
const PaymentHistoryPage = lazy(() => import("./pages/PaymentHistoryPage"));
const FinancialRecordsPage = lazy(() => import("./pages/FinancialRecordsPage"));
const MySlotChangeRequestsPage = lazy(() => import("./pages/MySlotChangeRequestsPage"));

const ScheduleHistoryPage = lazy(() => import("./pages/ScheduleHistoryPage"));
const PendingWorkDashboardPage = lazy(() => import("./pages/PendingWorkDashboardPage"));
const CoordinatorGraduationPlansPage = lazy(() => import("./pages/CoordinatorGraduationPlansPage"));
const AdvisorGraduationPlanViewPage = lazy(() => import("./pages/AdvisorGraduationPlanViewPage"));
const GraduationPlanBuilderPage = lazy(() => import("./pages/GraduationPlanBuilderPage"));
const AdvisorGraduationPlansPage = lazy(() => import("./pages/AdvisorGraduationPlansPage"));
const GraduationPlansPage = lazy(() => import("./pages/GraduationPlansPage"));
const ExitExamRequestsPage = lazy(() => import("./pages/ExitExamRequestsPage"));
const ScheduleActivityHistoryPage = lazy(() => import("./pages/ScheduleActivityHistoryPage"));
const ExtraHoursReceiptPage = lazy(() => import("./pages/ExtraHoursReceiptPage"));
const ExtraHoursCardDemoPage = lazy(() => import("./pages/ExtraHoursCardDemoPage"));

function AdvisingDirectory() {
  const { user } = useAuth();
  const location = useLocation();
  if (user?.role === "COORDINATOR") {
    const params = new URLSearchParams(location.search);
    params.set("studentType", "ADVISING");
    return <Navigate to={`/coordinator/students?${params}`} replace />;
  }
  return <AdvisingStudentsPage />;
}

function App() {
  const location = useLocation();
  const { user } = useAuth();
  const [theme, setTheme] = useState(() => window.localStorage.getItem("guc-theme") === "dark" ? "dark" : "light");

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    window.localStorage.setItem("guc-theme", theme);
  }, [theme]);

  return (
    <div className={`app-root theme-${theme}`}>
      <WorkspaceLayout key={user?.id || user?._id || user?.email || "signed-out"} theme={theme} setTheme={setTheme}>
      <RouteErrorBoundary key={location.pathname}>
      <Suspense fallback={<div className="route-loading" role="status"><span className="route-loading-spinner" aria-hidden="true" />Loading page…</div>}>
      <Routes>
        <Route path="/login" element={<LoginPage theme={theme} setTheme={setTheme} />} />
        <Route path="/forgot-password" element={<ForgotPasswordPage theme={theme} setTheme={setTheme} />} />
        <Route path="/reset-password" element={<ResetPasswordPage theme={theme} setTheme={setTheme} />} />
        <Route path="/home" element={<ProtectedRoute><HomePage /></ProtectedRoute>} />
        <Route path="/notifications" element={<ProtectedRoute><NotificationsPage /></ProtectedRoute>} />
        <Route path="/my/profile" element={<ProtectedRoute><ProfilePage /></ProtectedRoute>} />
        <Route path="/admin/terms" element={<AdminRoute><AcademicTermsPage /></AdminRoute>} />
        <Route path="/courses" element={<ProtectedRoute><CourseCataloguePage /></ProtectedRoute>} />
        <Route path="/admin/course-offerings" element={<AdminRoute><CourseOfferingListPage /></AdminRoute>} />
        <Route path="/admin/bachelor-projects" element={<AdminRoute><BachelorCataloguePage /></AdminRoute>} />
        <Route path="/admin/bachelor-offerings" element={<AdminRoute><BachelorOfferingsPage /></AdminRoute>} />
        <Route path="/admin/course-offerings/new" element={<AdminRoute><CourseOfferingFormPage /></AdminRoute>} />
        <Route path="/admin/course-offerings/:offeringId" element={<AdminRoute><CourseOfferingDetailPage /></AdminRoute>} />
        <Route path="/admin/course-offerings/:offeringId/edit" element={<AdminRoute><CourseOfferingFormPage /></AdminRoute>} />
        <Route path="/advising/students" element={<RoleRoute roles={["ADVISOR", "COORDINATOR"]}><AdvisingDirectory /></RoleRoute>} />
        <Route path="/advising/slot-change-requests" element={<RoleRoute roles={["ADVISOR", "COORDINATOR"]}><SlotChangeRequestsPage /></RoleRoute>} />
        <Route path="/admin/students" element={<AdminRoute><CoordinatorStudentsPage /></AdminRoute>} />
        <Route path="/coordinator/students" element={<RoleRoute roles={["COORDINATOR", "ADMINISTRATOR"]}><CoordinatorStudentsPage /></RoleRoute>} />
        <Route path="/coordinator/advisors" element={<RoleRoute roles={["COORDINATOR"]}><AdvisorMembershipPage /></RoleRoute>} />
        <Route path="/schedule-history" element={<RoleRoute roles={["COORDINATOR", "ADMINISTRATOR"]}><ScheduleHistoryPage /></RoleRoute>} />
        <Route path="/coordinator/pending-work" element={<RoleRoute roles={["COORDINATOR"]}><PendingWorkDashboardPage /></RoleRoute>} />
        <Route path="/coordinator/extra-hours-requests" element={<RoleRoute roles={["COORDINATOR"]}><CoordinatorExtraHoursRequestsPage /></RoleRoute>} />
        <Route path="/coordinator/mandatory-course-removal-requests" element={<RoleRoute roles={["COORDINATOR"]}><CoordinatorMandatoryRemovalRequestsPage /></RoleRoute>} />
        <Route path="/coordinator/graduation-plans" element={<RoleRoute roles={["COORDINATOR"]}><CoordinatorGraduationPlansPage /></RoleRoute>} />
        <Route path="/coordinator/graduation-plans/:planId" element={<RoleRoute roles={["COORDINATOR"]}><AdvisorGraduationPlanViewPage /></RoleRoute>} />
        <Route path="/coordinator/standard-schedules" element={<RoleRoute roles={["COORDINATOR", "ADMINISTRATOR"]}><StandardScheduleListPage /></RoleRoute>} />
        <Route path="/coordinator/standard-schedules/new" element={<RoleRoute roles={["COORDINATOR"]}><StandardScheduleFormPage /></RoleRoute>} />
        <Route path="/coordinator/standard-schedules/:templateId/edit" element={<RoleRoute roles={["COORDINATOR"]}><StandardScheduleFormPage /></RoleRoute>} />
        <Route path="/advising/students/:studentId" element={<RoleRoute roles={["ADVISOR", "COORDINATOR"]}><AdvisingStudentDetailPage /></RoleRoute>} />
        <Route path="/advising/students/:studentId/academic-history" element={<RoleRoute roles={["ADVISOR", "COORDINATOR"]}><AcademicHistoryPage /></RoleRoute>} />
        <Route path="/advising/students/:studentId/graduation-plan" element={<RoleRoute roles={["ADVISOR"]}><GraduationPlanBuilderPage /></RoleRoute>} />
        <Route path="/advising/graduation-plans" element={<RoleRoute roles={["ADVISOR"]}><AdvisorGraduationPlansPage /></RoleRoute>} />
        <Route path="/advising/graduation-plans/:planId" element={<RoleRoute roles={["ADVISOR"]}><AdvisorGraduationPlanViewPage /></RoleRoute>} />
        <Route path="/my/academic-history" element={<RoleRoute roles={["STUDENT"]}><AcademicHistoryPage /></RoleRoute>} />
        <Route path="/my/wallet" element={<RoleRoute roles={["STUDENT"]}><WalletPage /></RoleRoute>} />
        <Route path="/my/payment-history" element={<RoleRoute roles={["STUDENT"]}><PaymentHistoryPage /></RoleRoute>} />
        <Route path="/my/graduation-plans" element={<RoleRoute roles={["STUDENT"]}><GraduationPlansPage /></RoleRoute>} />
        <Route path="/my/exit-exam-requests" element={<RoleRoute roles={["STUDENT"]}><ExitExamRequestsPage /></RoleRoute>} />
        <Route path="/financial-records" element={<RoleRoute roles={["COORDINATOR", "ADMINISTRATOR"]}><FinancialRecordsPage /></RoleRoute>} />
        <Route path="/financial-records/:recordId" element={<RoleRoute roles={["COORDINATOR", "ADMINISTRATOR"]}><FinancialRecordsPage /></RoleRoute>} />
        <Route path="/coordinator/schedule-history" element={<RoleRoute roles={["COORDINATOR", "ADMINISTRATOR"]}><ScheduleActivityHistoryPage /></RoleRoute>} />
        <Route path="/admin/schedule-history" element={<RoleRoute roles={["COORDINATOR", "ADMINISTRATOR"]}><ScheduleActivityHistoryPage /></RoleRoute>} />
        <Route path="/my/extra-hours-requests" element={<RoleRoute roles={["STUDENT"]}><ExtraHoursSettlementChoicePage /></RoleRoute>} />
        <Route path="/my/extra-hours-requests/:requestId/receipt" element={<RoleRoute roles={["STUDENT"]}><ExtraHoursReceiptPage /></RoleRoute>} />
        <Route path="/my/extra-hours-payment/:requestId" element={<RoleRoute roles={["STUDENT"]}><ExtraHoursCardDemoPage /></RoleRoute>} />
        <Route path="/my/scheduling-preferences" element={<RoleRoute roles={["STUDENT"]}><SchedulingPreferencesPage /></RoleRoute>} />
        <Route path="/advising/students/:studentId/scheduling-preferences" element={<RoleRoute roles={["ADVISOR", "COORDINATOR"]}><SchedulingPreferencesPage /></RoleRoute>} />
        <Route path="/my/schedule" element={<RoleRoute roles={["STUDENT", "ADVISOR", "COORDINATOR", "ADMINISTRATOR"]}><SchedulePage /></RoleRoute>} />
        <Route path="/advising/students/:studentId/schedule" element={<RoleRoute roles={["ADVISOR", "COORDINATOR"]}><SchedulePage /></RoleRoute>} />
        <Route path="/admin/students/:studentId/schedule" element={<RoleRoute roles={["ADMINISTRATOR"]}><SchedulePage /></RoleRoute>} />
        <Route path="/coordinator/students/:studentId/schedule" element={<RoleRoute roles={["COORDINATOR"]}><SchedulePage /></RoleRoute>} />
        <Route path="/schedule/swap-groups" element={<RoleRoute roles={["STUDENT"]}><EligibleSwapGroupsPage /></RoleRoute>} />
        <Route path="/schedule/swap-requests" element={<RoleRoute roles={["STUDENT"]}><SwapRequestsPage /></RoleRoute>} />
        <Route path="/my/slot-change-requests" element={<RoleRoute roles={["STUDENT"]}><MySlotChangeRequestsPage /></RoleRoute>} />
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
      </Suspense>
      </RouteErrorBoundary>
      </WorkspaceLayout>
    </div>
  );
}

export default App;
