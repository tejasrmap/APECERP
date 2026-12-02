import React, { Suspense, lazy } from 'react';
import { Routes, Route } from 'react-router-dom';
import { MotionConfig } from 'motion/react';
import { Loader2 } from 'lucide-react';

// Eagerly loaded (always needed)
import Login from './components/Login';
import ProtectedRoute from './components/ProtectedRoute';
import Dashboard from './components/Dashboard';
import Watermark from './components/Watermark';
import { AuthProvider } from './context/AuthContext';
import { ChristmasProvider } from './components/christmas';
import ErrorBoundary from './components/common/ErrorBoundary';

// Lazy loaded (only parsed when the route is visited)
const Overview     = lazy(() => import('./components/Overview'));
const Projects     = lazy(() => import('./components/Projects'));
const Team         = lazy(() => import('./components/Team'));
const Chat         = lazy(() => import('./components/Chat'));
const Settings     = lazy(() => import('./components/Settings'));
const TeamControl  = lazy(() => import('./components/TeamControl'));
const RolesPermissions = lazy(() => import('./components/RolesPermissions'));
const Scheduling   = lazy(() => import('./components/Scheduling'));
const ProfileView  = lazy(() => import('./components/ProfileView'));
const Attendance   = lazy(() => import('./components/Attendance'));
const Reports      = lazy(() => import('./components/Reports'));
const Leaves       = lazy(() => import('./components/Leaves'));
const LiveTracking = lazy(() => import('./components/LiveTracking'));
const LocationHistory = lazy(() => import('./components/LocationHistory'));
const MyProfile    = lazy(() => import('./components/MyProfile'));
const DailyReports = lazy(() => import('./components/DailyReports'));
const Leads        = lazy(() => import('./components/Leads'));
const PrivacyPolicy = lazy(() => import('./components/PrivacyPolicy'));
const TrackingHealthMonitor = lazy(() => import('./components/TrackingHealthMonitor'));
const AttendanceCalendar = lazy(() => import('./components/AttendanceCalendar'));
const NotificationsCenter = lazy(() => import('./components/NotificationsCenter'));

const PageLoader = () => (
  <div className="absolute inset-0 flex items-center justify-center bg-[#070a13]/50 z-30">
    <Loader2 className="w-10 h-10 animate-spin text-cyan-400" />
  </div>
);

export default function App() {
  return (
    <MotionConfig reducedMotion="user">
    <ErrorBoundary moduleName="APEC ERP Application">
      <AuthProvider>
        <ChristmasProvider>
          <Watermark />
          <Routes>
      <Route path="/" element={<Login />} />
      <Route path="/privacy-policy" element={
        <Suspense fallback={<PageLoader />}><PrivacyPolicy /></Suspense>
      } />
      <Route path="/privacy-policy.html" element={
        <Suspense fallback={<PageLoader />}><PrivacyPolicy /></Suspense>
      } />
      <Route path="/privacy" element={
        <Suspense fallback={<PageLoader />}><PrivacyPolicy /></Suspense>
      } />
      <Route path="/profile/:id" element={
        <Suspense fallback={<PageLoader />}><ProfileView /></Suspense>
      } />
      <Route element={<ProtectedRoute />}>
        <Route path="/dashboard" element={<Dashboard />}>
          <Route index element={
            <ErrorBoundary moduleName="Dashboard Overview">
              <Suspense fallback={<PageLoader />}><Overview /></Suspense>
            </ErrorBoundary>
          } />
          <Route path="projects" element={
            <ErrorBoundary moduleName="Projects">
              <Suspense fallback={<PageLoader />}><Projects /></Suspense>
            </ErrorBoundary>
          } />
          <Route path="team" element={
            <ErrorBoundary moduleName="Team">
              <Suspense fallback={<PageLoader />}><Team /></Suspense>
            </ErrorBoundary>
          } />
          <Route path="workforce" element={
            <ErrorBoundary moduleName="Communication Center">
              <Suspense fallback={<PageLoader />}><Chat /></Suspense>
            </ErrorBoundary>
          } />
          <Route path="settings" element={
            <ErrorBoundary moduleName="Settings">
              <Suspense fallback={<PageLoader />}><Settings /></Suspense>
            </ErrorBoundary>
          } />
          <Route path="my-profile" element={
            <ErrorBoundary moduleName="My Profile">
              <Suspense fallback={<PageLoader />}><MyProfile /></Suspense>
            </ErrorBoundary>
          } />
          <Route path="daily-reports" element={
            <ErrorBoundary moduleName="Daily Reports">
              <Suspense fallback={<PageLoader />}><DailyReports /></Suspense>
            </ErrorBoundary>
          } />
          <Route path="team-control" element={
            <ErrorBoundary moduleName="Team Control">
              <Suspense fallback={<PageLoader />}><TeamControl /></Suspense>
            </ErrorBoundary>
          } />
          <Route path="roles" element={
            <ErrorBoundary moduleName="Roles & Permissions">
              <Suspense fallback={<PageLoader />}><RolesPermissions /></Suspense>
            </ErrorBoundary>
          } />
          <Route path="scheduling" element={
            <ErrorBoundary moduleName="Scheduling">
              <Suspense fallback={<PageLoader />}><Scheduling /></Suspense>
            </ErrorBoundary>
          } />
          <Route path="attendance" element={
            <ErrorBoundary moduleName="Attendance">
              <Suspense fallback={<PageLoader />}><Attendance /></Suspense>
            </ErrorBoundary>
          } />
          <Route path="reports" element={
            <ErrorBoundary moduleName="Reports">
              <Suspense fallback={<PageLoader />}><Reports /></Suspense>
            </ErrorBoundary>
          } />
          <Route path="leaves" element={
            <ErrorBoundary moduleName="Leaves">
              <Suspense fallback={<PageLoader />}><Leaves /></Suspense>
            </ErrorBoundary>
          } />
          <Route path="live-tracking" element={
            <ErrorBoundary moduleName="Live Tracking">
              <Suspense fallback={<PageLoader />}><LiveTracking /></Suspense>
            </ErrorBoundary>
          } />
          <Route path="location-history" element={
            <ErrorBoundary moduleName="Location History">
              <Suspense fallback={<PageLoader />}><LocationHistory /></Suspense>
            </ErrorBoundary>
          } />
          <Route path="leads" element={
            <ErrorBoundary moduleName="Leads">
              <Suspense fallback={<PageLoader />}><Leads /></Suspense>
            </ErrorBoundary>
          } />
          <Route path="tracking-monitor" element={
            <ErrorBoundary moduleName="Tracking Health Monitor">
              <Suspense fallback={<PageLoader />}><TrackingHealthMonitor /></Suspense>
            </ErrorBoundary>
          } />
          <Route path="attendance-calendar" element={
            <ErrorBoundary moduleName="Attendance Calendar">
              <Suspense fallback={<PageLoader />}><AttendanceCalendar /></Suspense>
            </ErrorBoundary>
          } />
          <Route path="notifications" element={
            <ErrorBoundary moduleName="Notifications Center">
              <Suspense fallback={<PageLoader />}><NotificationsCenter /></Suspense>
            </ErrorBoundary>
          } />

        </Route>
      </Route>
    </Routes>
    </ChristmasProvider>
    </AuthProvider>
    </ErrorBoundary>
    </MotionConfig>
  );
}
