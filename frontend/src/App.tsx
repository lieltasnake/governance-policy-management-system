import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext';
import { ProtectedRoute, PublicRoute } from './components/routing/ProtectedRoute';
import { MainLayout } from './components/layout/MainLayout';
import { LoginPage } from './pages/LoginPage';
import { ChangePasswordPage } from './pages/ChangePasswordPage';
import { DashboardPage } from './pages/DashboardPage';
import { ProfilePage } from './pages/ProfilePage';
import { UsersPage } from './pages/UsersPage';
import { PoliciesPage } from './pages/PoliciesPage';

function AppRoutes() {
  return (
    <Routes>
      {/* Public routes */}
      <Route element={<PublicRoute><LoginPage /></PublicRoute>}>
        <Route path="/login" />
      </Route>

      <Route element={<ProtectedRoute><ChangePasswordPage /></ProtectedRoute>}>
        <Route path="/change-password" />
      </Route>

      {/* Protected routes with layout */}
      <Route element={<ProtectedRoute requirePasswordChange><MainLayout /></ProtectedRoute>}>
        <Route path="/dashboard" element={<DashboardPage />} />
        <Route path="/profile" element={<ProfilePage />} />
        <Route path="/policies" element={<PoliciesPage />} />
        <Route path="/users" element={<UsersPage />} />
        <Route path="/settings" element={<div>Settings page - Coming soon</div>} />
      </Route>

      {/* Redirect root to dashboard */}
      <Route path="/" element={<Navigate to="/dashboard" replace />} />
      <Route path="*" element={<Navigate to="/dashboard" replace />} />
    </Routes>
  );
}

function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <AppRoutes />
      </AuthProvider>
    </BrowserRouter>
  );
}

export default App;