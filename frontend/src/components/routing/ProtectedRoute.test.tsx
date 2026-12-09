import { render, screen } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ProtectedRoute } from './ProtectedRoute';

const { mockUseAuth } = vi.hoisted(() => ({ mockUseAuth: vi.fn() }));

vi.mock('../../context/AuthContext', () => ({
  useAuth: () => mockUseAuth(),
}));

function renderProtected(requirePasswordChange: boolean) {
  return render(
    <MemoryRouter initialEntries={['/secret']}>
      <Routes>
        <Route path="/login" element={<div>Login Page</div>} />
        <Route path="/change-password" element={<div>Change Password Page</div>} />
        <Route
          path="/secret"
          element={
            <ProtectedRoute requirePasswordChange={requirePasswordChange}>
              <div>Secret Content</div>
            </ProtectedRoute>
          }
        />
      </Routes>
    </MemoryRouter>,
  );
}

describe('ProtectedRoute', () => {
  beforeEach(() => {
    mockUseAuth.mockReset();
  });

  it('shows a loading indicator while auth state is loading', () => {
    mockUseAuth.mockReturnValue({ user: null, isLoading: true, isAuthenticated: false });
    renderProtected(false);
    expect(screen.getByText('Loading...')).toBeInTheDocument();
  });

  it('redirects unauthenticated users to /login', () => {
    mockUseAuth.mockReturnValue({ user: null, isLoading: false, isAuthenticated: false });
    renderProtected(false);
    expect(screen.getByText('Login Page')).toBeInTheDocument();
    expect(screen.queryByText('Secret Content')).not.toBeInTheDocument();
  });

  it('redirects mustChangePassword users to /change-password when requirePasswordChange is set', () => {
    mockUseAuth.mockReturnValue({
      user: { id: 'u1', mustChangePassword: true },
      isLoading: false,
      isAuthenticated: true,
    });
    renderProtected(true);
    expect(screen.getByText('Change Password Page')).toBeInTheDocument();
    expect(screen.queryByText('Secret Content')).not.toBeInTheDocument();
  });

  it('renders protected content when requirePasswordChange is set but password change is not required', () => {
    mockUseAuth.mockReturnValue({
      user: { id: 'u1', mustChangePassword: false },
      isLoading: false,
      isAuthenticated: true,
    });
    renderProtected(true);
    expect(screen.getByText('Secret Content')).toBeInTheDocument();
  });

  it('renders protected content for mustChangePassword users when requirePasswordChange is not set', () => {
    mockUseAuth.mockReturnValue({
      user: { id: 'u1', mustChangePassword: true },
      isLoading: false,
      isAuthenticated: true,
    });
    renderProtected(false);
    expect(screen.getByText('Secret Content')).toBeInTheDocument();
  });
});