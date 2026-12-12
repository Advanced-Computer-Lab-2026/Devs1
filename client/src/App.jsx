import AdministratorNavigationMotion from "./components/AdministratorNavigationMotion";
import { lazy, Suspense, useLayoutEffect } from "react";
import AppToaster from "./components/AppToaster";
import AdvisorNavigationProvider from "./components/AdvisorNavigationProvider";
import PlannerRouteSkeleton from "./pages/PlannerRouteSkeleton";
import { Navigate, Route, Routes } from "react-router-dom";
import { LoginPage, ForgotPasswordPage, ResetPasswordPage } from "./pages/auth/AuthPages";
import HomePage from "./pages/HomePage";
import RoomsPage, { RoomManagementPage } from "./pages/RoomsPage";
import MyRoomReservationsPage from "./pages/MyRoomReservationsPage";
import RoomReservationRequestsPage from "./pages/RoomReservationRequestsPage";
import RoomClosuresPage from "./pages/RoomClosuresPage";
import { AdminRoute, ProtectedRoute, RoleRoute } from "./app/routeGuards";
import { useAuth } from "./context/useAuth";
import CourseOfferingListPage from "./pages/CourseOfferingListPage";
import NotificationsPage from "./pages/NotificationsPage";
import CourseOfferingFormPage from "./pages/CourseOfferingFormPage";
import CourseOfferingDetailPage from "./pages/CourseOfferingDetailPage";
import AcademicTermsPage from "./pages/AcademicTermsPage";
import CourseCataloguePage from "./pages/CourseCataloguePage";
import AdvisingStudentsPage from "./pages/AdvisingStudentsPage";
import SlotChangeRequestsPage from "./pages/SlotChangeRequestsPage";
import AdvisingStudentDetailPage, { AdvisingStudentOtherDetailsPage, CoordinatorStudentDraftPage, AdvisorStudentDraftPage } from "./pages/AdvisingStudentDetailPage";
import AcademicHistoryPage from "./pages/AcademicHistoryPage";
import GpaWhatIfPage from "./pages/GpaWhatIfPage";
import WalletPage from "./pages/WalletPage";
import ExtraHoursSettlementChoicePage from "./pages/ExtraHoursSettlementChoicePage";
import ExtraHoursRequestHistoryPage from "./pages/ExtraHoursRequestHistoryPage";
import ExtraHoursReceiptPage from "./pages/ExtraHoursReceiptPage";
import ExtraHoursStripeCheckoutPage from "./pages/ExtraHoursStripeCheckoutPage";
import CoordinatorStudentsPage from "./pages/CoordinatorStudentsPage";
import DemandOraclePage from "./pages/DemandOraclePage";
import AdminStudentDetailsPage, { CoordinatorNormalStudentDetailsPage } from "./pages/AdminStudentDetailsPage";
import CoordinatorExtraHoursRequestsPage from "./pages/CoordinatorExtraHoursRequestsPage";
import CoordinatorMandatoryRemovalRequestsPage from "./pages/CoordinatorMandatoryRemovalRequestsPage";
import CoordinatorGraduationPlansPage from "./pages/CoordinatorGraduationPlansPage";
import BachelorCataloguePage from "./pages/BachelorCataloguePage";
import BachelorOfferingsPage from "./pages/BachelorOfferingsPage";
import StandardScheduleListPage from "./pages/StandardScheduleListPage";
import StandardScheduleFormPage from "./pages/StandardScheduleFormPage";
import SchedulePage from "./pages/SchedulePage";
import EventsPage from "./pages/EventsPage";
import EligibleSwapGroupsPage from "./pages/EligibleSwapGroupsPage";
import SwapRequestsPage from "./pages/SwapRequestsPage";
import SchedulingPreferencesPage from "./pages/SchedulingPreferencesPage";
import ProfilePage from "./pages/ProfilePage";
import "./App.css";
import PaymentHistoryPage from "./pages/PaymentHistoryPage";
import GraduationPlansPage from "./pages/GraduationPlansPage";
import GraduationPlanBuilderPage from "./pages/GraduationPlanBuilderPage";
import AdvisorGraduationPlansPage from "./pages/AdvisorGraduationPlansPage";
import CoordinatorGraduationPlanDetail from "./pages/CoordinatorGraduationPlanDetail";
import AdvisorGraduationPlanModal from "./pages/AdvisorGraduationPlanModal";
import FinancialRecordsPage from "./pages/FinancialRecordsPage";
import "./pages/courseOffering.css";
import "./frontendTheme.css";
import "./roleAlignment.css";
import "./xControls.css";
import "./actionButtons.css";
import "./modalAlignment.css";
import MySlotChangeRequestsPage from "./pages/MySlotChangeRequestsPage";
import ScheduleActivityHistoryPage from "./pages/ScheduleActivityHistoryPage";
import PendingWorkDashboardPage from "./pages/PendingWorkDashboardPage";
import ScheduleHistoryPage from "./pages/ScheduleHistoryPage";
import CvDraftsPage from "./pages/CvDraftsPage";
const PlannerPage = lazy(() => import("./pages/PlannerPage"));

function App() {
  const { user } = useAuth();
  const isNormalStudent = user?.role === "STUDENT" && user.studentType === "NORMAL";

  useLayoutEffect(() => {
    document.documentElement.dataset.theme = "light";
    window.localStorage.setItem("guc-theme", "light");
  }, []);

  return (
    <div className="app-root theme-light" data-normal-student={isNormalStudent ? "" : undefined}>
      <AdvisorNavigationProvider>
      <AppToaster />
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/forgot-password" element={<ForgotPasswordPage />} />
        <Route path="/reset-password" element={<ResetPasswordPage />} />
        <Route path="/home" element={<ProtectedRoute><HomePage /></ProtectedRoute>} />
        <Route path="/rooms" element={<ProtectedRoute><RoomsPage /></ProtectedRoute>} />
        <Route path="/my/room-reservations" element={<ProtectedRoute><MyRoomReservationsPage /></ProtectedRoute>} />
        <Route path="/room-reservations" element={<RoleRoute roles={["COORDINATOR", "ADMINISTRATOR"]}><RoomReservationRequestsPage /></RoleRoute>} />
        <Route path="/room-closures" element={<RoleRoute roles={["COORDINATOR", "ADMINISTRATOR"]}><RoomClosuresPage /></RoleRoute>} />
        <Route path="/admin/rooms" element={<AdminRoute><RoomManagementPage /></AdminRoute>} />
        <Route path="/notifications" element={<ProtectedRoute><NotificationsPage /></ProtectedRoute>} />
        <Route path="/my/profile" element={<ProtectedRoute><ProfilePage /></ProtectedRoute>} />
        <Route path="/my/cvs" element={<RoleRoute roles={["STUDENT"]}><CvDraftsPage /></RoleRoute>} />
        <Route path="/my/cvs/new" element={<RoleRoute roles={["STUDENT"]}><CvDraftsPage /></RoleRoute>} />
        <Route path="/my/cvs/:draftId" element={<RoleRoute roles={["STUDENT"]}><CvDraftsPage /></RoleRoute>} />
        <Route path="/admin/terms" element={<AdminRoute><AcademicTermsPage /></AdminRoute>} />
        <Route path="/courses" element={<ProtectedRoute><CourseCataloguePage /></ProtectedRoute>} />
        <Route path="/admin/course-offerings" element={<AdminRoute><CourseOfferingListPage /></AdminRoute>} />
        <Route path="/admin/demand-oracle" element={<AdminRoute><DemandOraclePage /></AdminRoute>} />
        <Route path="/admin/bachelor-projects" element={<AdminRoute><BachelorCataloguePage /></AdminRoute>} />
        <Route path="/admin/bachelor-offerings" element={<AdminRoute><BachelorOfferingsPage /></AdminRoute>} />
        <Route path="/admin/course-offerings/new" element={<AdminRoute><CourseOfferingFormPage /></AdminRoute>} />
        <Route path="/admin/course-offerings/:offeringId" element={<AdminRoute><CourseOfferingDetailPage /></AdminRoute>} />
        <Route path="/admin/course-offerings/:offeringId/edit" element={<AdminRoute><CourseOfferingFormPage /></AdminRoute>} />
        <Route path="/advising/students" element={<RoleRoute roles={["ADVISOR", "COORDINATOR"]}><AdvisingStudentsPage /></RoleRoute>} />
        <Route path="/advising/slot-change-requests" element={<RoleRoute roles={["ADVISOR", "COORDINATOR"]}><SlotChangeRequestsPage /></RoleRoute>} />
        <Route path="/admin/students" element={<AdminRoute><CoordinatorStudentsPage /></AdminRoute>} />
        <Route path="/admin/students/:studentId" element={<AdminRoute><AdminStudentDetailsPage /></AdminRoute>} />
        <Route path="/coordinator/students" element={<RoleRoute roles={["COORDINATOR", "ADMINISTRATOR"]}><CoordinatorStudentsPage /></RoleRoute>} />
        <Route path="/coordinator/students/:studentId/normal-details" element={<RoleRoute roles={["COORDINATOR"]}><CoordinatorNormalStudentDetailsPage /></RoleRoute>} />
        <Route path="/schedule-history" element={<RoleRoute roles={["COORDINATOR", "ADMINISTRATOR"]}><ScheduleHistoryPage /></RoleRoute>} />
        <Route path="/coordinator/pending-work" element={<RoleRoute roles={["COORDINATOR"]}><PendingWorkDashboardPage /></RoleRoute>} />
        <Route path="/coordinator/extra-hours-requests" element={<RoleRoute roles={["COORDINATOR"]}><CoordinatorExtraHoursRequestsPage /></RoleRoute>} />
        <Route path="/coordinator/mandatory-course-removal-requests" element={<RoleRoute roles={["COORDINATOR"]}><CoordinatorMandatoryRemovalRequestsPage /></RoleRoute>} />
        <Route path="/coordinator/graduation-plans" element={<RoleRoute roles={["COORDINATOR"]}><CoordinatorGraduationPlansPage /></RoleRoute>} />
        <Route path="/coordinator/graduation-plans/:planId" element={<RoleRoute roles={["COORDINATOR"]}><CoordinatorGraduationPlanDetail /></RoleRoute>} />
        <Route path="/coordinator/standard-schedules" element={<RoleRoute roles={["COORDINATOR", "ADMINISTRATOR"]}><StandardScheduleListPage /></RoleRoute>} />
        <Route path="/coordinator/standard-schedules/new" element={<RoleRoute roles={["COORDINATOR"]}><StandardScheduleFormPage /></RoleRoute>} />
        <Route path="/coordinator/standard-schedules/:templateId/edit" element={<RoleRoute roles={["COORDINATOR"]}><StandardScheduleFormPage /></RoleRoute>} />
        <Route path="/advising/students/:studentId" element={<RoleRoute roles={["ADVISOR", "COORDINATOR"]}><AdvisingStudentDetailPage /></RoleRoute>} />
        <Route path="/coordinator/students/:studentId" element={<RoleRoute roles={["COORDINATOR", "ADMINISTRATOR"]}><AdvisingStudentDetailPage /></RoleRoute>} />
        <Route path="/coordinator/students/:studentId/draft-schedule" element={<RoleRoute roles={["COORDINATOR"]}><CoordinatorStudentDraftPage /></RoleRoute>} />
        <Route path="/advising/students/:studentId/draft-schedule" element={<RoleRoute roles={["ADVISOR"]}><AdvisorStudentDraftPage /></RoleRoute>} />
        <Route path="/advising/students/:studentId/other-details" element={<RoleRoute roles={["ADVISOR", "COORDINATOR"]}><AdvisingStudentOtherDetailsPage /></RoleRoute>} />
        <Route path="/advising/students/:studentId/academic-history" element={<RoleRoute roles={["ADVISOR", "COORDINATOR"]}><AcademicHistoryPage /></RoleRoute>} />
        <Route path="/advising/students/:studentId/extra-hours-requests/history" element={<RoleRoute roles={["ADVISOR", "COORDINATOR"]}><ExtraHoursRequestHistoryPage /></RoleRoute>} />
        <Route path="/advising/students/:studentId/graduation-plan" element={<RoleRoute roles={["ADVISOR"]}><GraduationPlanBuilderPage /></RoleRoute>} />
        <Route path="/advising/graduation-plans" element={<RoleRoute roles={["ADVISOR"]}><AdvisorGraduationPlansPage /></RoleRoute>}>
          <Route path=":planId" element={<AdvisorGraduationPlanModal />} />
        </Route>
        <Route path="/my/academic-history" element={<RoleRoute roles={["STUDENT"]}><AcademicHistoryPage /></RoleRoute>} />
        <Route path="/my/gpa-what-if" element={<RoleRoute roles={["STUDENT"]}><GpaWhatIfPage /></RoleRoute>} />
        <Route path="/my/wallet" element={<RoleRoute roles={["STUDENT"]}><WalletPage /></RoleRoute>} />
        <Route path="/my/payment-history" element={<RoleRoute roles={["STUDENT"]}><PaymentHistoryPage /></RoleRoute>} />
        <Route path="/my/graduation-plans-and-exit-exams" element={<RoleRoute roles={["STUDENT"]}><GraduationPlansPage /></RoleRoute>} />
        <Route path="/financial-records" element={<RoleRoute roles={["COORDINATOR", "ADMINISTRATOR"]}><FinancialRecordsPage /></RoleRoute>} />
        <Route path="/financial-records/:recordId" element={<RoleRoute roles={["COORDINATOR", "ADMINISTRATOR"]}><FinancialRecordsPage /></RoleRoute>} />
        <Route path="/coordinator/schedule-history" element={<RoleRoute roles={["COORDINATOR", "ADMINISTRATOR"]}><ScheduleActivityHistoryPage /></RoleRoute>} />
        <Route path="/admin/schedule-history" element={<RoleRoute roles={["COORDINATOR", "ADMINISTRATOR"]}><ScheduleActivityHistoryPage /></RoleRoute>} />
        <Route path="/my/extra-hours-requests" element={<RoleRoute roles={["STUDENT"]}><ExtraHoursSettlementChoicePage /></RoleRoute>} />
        <Route path="/my/extra-hours-requests/history" element={<RoleRoute roles={["STUDENT"]}><ExtraHoursRequestHistoryPage /></RoleRoute>} />
        <Route path="/my/extra-hours-requests/:requestId/receipt" element={<RoleRoute roles={["STUDENT"]}><ExtraHoursReceiptPage /></RoleRoute>} />
        <Route path="/my/extra-hours-payment/:requestId" element={<RoleRoute roles={["STUDENT"]}><ExtraHoursStripeCheckoutPage /></RoleRoute>} />
        <Route path="/my/scheduling-preferences" element={<RoleRoute roles={["STUDENT"]}><SchedulingPreferencesPage /></RoleRoute>} />
        <Route path="/advising/students/:studentId/scheduling-preferences" element={<RoleRoute roles={["ADVISOR", "COORDINATOR"]}><SchedulingPreferencesPage /></RoleRoute>} />
        <Route path="/my/events" element={<RoleRoute roles={["STUDENT"]}><EventsPage /></RoleRoute>} />
        <Route path="/my/schedule" element={<RoleRoute roles={["STUDENT", "ADVISOR", "COORDINATOR", "ADMINISTRATOR"]}><SchedulePage /></RoleRoute>} />
        <Route path="/my/planner/*" element={<RoleRoute roles={["STUDENT"]}><Suspense fallback={<PlannerRouteSkeleton />}><PlannerPage /></Suspense></RoleRoute>} />
        <Route path="/advising/students/:studentId/schedule" element={<RoleRoute roles={["ADVISOR", "COORDINATOR"]}><SchedulePage /></RoleRoute>} />
        <Route path="/admin/students/:studentId/schedule" element={<RoleRoute roles={["ADMINISTRATOR"]}><SchedulePage /></RoleRoute>} />
        <Route path="/coordinator/students/:studentId/schedule" element={<RoleRoute roles={["COORDINATOR"]}><SchedulePage /></RoleRoute>} />
        <Route path="/schedule/swap-groups" element={<RoleRoute roles={["STUDENT"]}><EligibleSwapGroupsPage /></RoleRoute>} />
        <Route path="/schedule/swap-requests" element={<RoleRoute roles={["STUDENT"]}><SwapRequestsPage /></RoleRoute>} />
        <Route path="/my/slot-change-requests" element={<RoleRoute roles={["STUDENT"]}><MySlotChangeRequestsPage /></RoleRoute>} />
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
      <AdministratorNavigationMotion />
      </AdvisorNavigationProvider>
    </div>
  );
}

export default App;
