import { pages } from "./utils/pageLoaders";
import { lazy } from "react";
import { Routes, Route, Navigate } from "react-router-dom";
import Layout from "./components/Layout";
import Login from "./pages/Login";
import ProtectedRoute from "./components/ProtectedRoute";
import { getRole, isLoggedIn } from "./utils/auth";

const ShiftMarket = lazy(pages["/market"]);
const EmployeeHome = lazy(() => import("./pages/EmployeeHome"));
const Dashboard = lazy(() => import("./pages/Dashboard"));
const EmployeePage = lazy(pages["/employeePage"]);
const ShiftsCalendar = lazy(pages["/shifts"]);
const AvailabilityPage = lazy(pages["/availabilityPage"]);
const NotificationPage = lazy(pages["/notifications"]);
const CreateSchedule = lazy(pages["/createSchedule"]);
const AttendancePage = lazy(pages["/attendance"]);
const AttendanceHistoryPage = lazy(pages["/attendance/history"]);
const ProfilePage = lazy(pages["/profile"]);
const PayrollPage = lazy(pages["/payroll"]);
const ShiftSwapManagementPage = lazy(pages["/shiftSwaps"]);
const StatisticsPage = lazy(pages["/statistics"]);

// Read storage when the matching route mounts, including immediately after sign-in.
function Home() {
  return getRole() === "ADMIN" ? <Dashboard /> : <EmployeeHome />;
}

function LoginRoute() {
  return isLoggedIn() ? <Navigate to="/" replace /> : <Login />;
}

function App() {
  return (
    <Routes>
      <Route
        path="/login"
        element={<LoginRoute />}
      />

      <Route
        path="/"
        element={
          <ProtectedRoute>
            <Layout />
          </ProtectedRoute>
        }
      >
        <Route index element={<Home />} />

        {/* ADMIN */}
        <Route
          path="statistics"
          element={
            <ProtectedRoute roles={["ADMIN"]}>
              <StatisticsPage />
            </ProtectedRoute>
          }
        />

        <Route
          path="employeePage"
          element={
            <ProtectedRoute roles={["ADMIN"]}>
              <EmployeePage />
            </ProtectedRoute>
          }
        />

        <Route path="employeeRoles" element={<Navigate to="/employeePage" />} />

        <Route path="userPage" element={<Navigate to="/employeePage" />} />

        <Route
          path="shiftManagement"
          element={<Navigate to="/createSchedule" />}
        />

        <Route
          path="shiftSwaps"
          element={
            <ProtectedRoute roles={["ADMIN"]}>
              <ShiftSwapManagementPage />
            </ProtectedRoute>
          }
        />

        <Route
          path="availabilityPage"
          element={
            <ProtectedRoute roles={["ADMIN", "EMPLOYEE"]}>
              <AvailabilityPage />
            </ProtectedRoute>
          }
        />

        {/* BOTH */}
        <Route path="market" element={<ShiftMarket />} />
        <Route path="shifts" element={<ShiftsCalendar />} />
        <Route
          path="createSchedule"
          element={
            <ProtectedRoute roles={["ADMIN"]}>
              <CreateSchedule />
            </ProtectedRoute>
          }
        />
        <Route
          path="attendance"
          element={
            <ProtectedRoute roles={["ADMIN", "EMPLOYEE"]}>
              <AttendancePage />
            </ProtectedRoute>
          }
        />
        <Route
          path="attendance/history"
          element={
            <ProtectedRoute roles={["ADMIN", "EMPLOYEE"]}>
              <AttendanceHistoryPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="profile"
          element={
            <ProtectedRoute roles={["EMPLOYEE"]}>
              <ProfilePage />
            </ProtectedRoute>
          }
        />
        <Route path="notifications" element={<NotificationPage />} />

        {/* ADMIN */}
        <Route
          path="payroll"
          element={
            <ProtectedRoute roles={["ADMIN", "EMPLOYEE"]}>
              <PayrollPage />
            </ProtectedRoute>
          }
        />
      </Route>

      {/* 🔥 fallback */}
      <Route path="*" element={<Navigate to="/login" />} />
    </Routes>
  );
}

export default App;
