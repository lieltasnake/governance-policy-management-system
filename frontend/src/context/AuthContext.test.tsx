import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { AuthProvider, useAuth } from './AuthContext';

const { mockApi } = vi.hoisted(() => ({
  mockApi: {
    isAuthenticated: vi.fn(),
    getMe: vi.fn(),
    login: vi.fn(),
    logout: vi.fn(),
    changePassword: vi.fn(),
  },
}));

vi.mock('../lib/api', () => ({
  api: mockApi,
}));

function AuthConsumer() {
  const { user, isAuthenticated, login, logout, changePassword } = useAuth();
  return (
    <div>
      <span data-testid="auth-state">{isAuthenticated ? 'authenticated' : 'anonymous'}</span>
      <span data-testid="user-email">{user?.email ?? 'none'}</span>
      <button onClick={() => login('a@b.local', 'pw')}>login</button>
      <button onClick={() => logout()}>logout</button>
      <button onClick={() => changePassword('old', 'new')}>change</button>
    </div>
  );
}

describe('AuthContext', () => {
  beforeEach(() => {
    mockApi.isAuthenticated.mockReset();
    mockApi.getMe.mockReset();
    mockApi.login.mockReset();
    mockApi.logout.mockReset();
    mockApi.changePassword.mockReset();
  });

  it('starts anonymous when there is no stored access token', async () => {
    mockApi.isAuthenticated.mockReturnValue(false);
    render(
      <AuthProvider>
        <AuthConsumer />
      </AuthProvider>,
    );
    await waitFor(() => expect(screen.getByTestId('auth-state')).toHaveTextContent('anonymous'));
    expect(mockApi.getMe).not.toHaveBeenCalled();
  });

  it('restores the user from /me when an access token exists', async () => {
    mockApi.isAuthenticated.mockReturnValue(true);
    mockApi.getMe.mockResolvedValue({ id: 'u1', email: 'a@b.local', mustChangePassword: false });
    render(
      <AuthProvider>
        <AuthConsumer />
      </AuthProvider>,
    );
    await waitFor(() => expect(screen.getByTestId('auth-state')).toHaveTextContent('authenticated'));
    expect(screen.getByTestId('user-email')).toHaveTextContent('a@b.local');
  });

  it('sets the user on login and clears it on logout', async () => {
    mockApi.isAuthenticated.mockReturnValue(false);
    mockApi.login.mockResolvedValue({ accessToken: 't', user: { id: 'u1', email: 'a@b.local' } });
    mockApi.logout.mockResolvedValue(undefined);

    render(
      <AuthProvider>
        <AuthConsumer />
      </AuthProvider>,
    );
    await waitFor(() => expect(screen.getByTestId('auth-state')).toHaveTextContent('anonymous'));

    fireEvent.click(screen.getByText('login'));
    await waitFor(() => expect(screen.getByTestId('auth-state')).toHaveTextContent('authenticated'));
    expect(screen.getByTestId('user-email')).toHaveTextContent('a@b.local');

    fireEvent.click(screen.getByText('logout'));
    await waitFor(() => expect(screen.getByTestId('auth-state')).toHaveTextContent('anonymous'));
  });

  it('clears the user after a successful password change', async () => {
    mockApi.isAuthenticated.mockReturnValue(false);
    mockApi.login.mockResolvedValue({ accessToken: 't', user: { id: 'u1', email: 'a@b.local' } });
    mockApi.changePassword.mockResolvedValue(undefined);

    render(
      <AuthProvider>
        <AuthConsumer />
      </AuthProvider>,
    );
    await waitFor(() => expect(screen.getByTestId('auth-state')).toHaveTextContent('anonymous'));

    fireEvent.click(screen.getByText('login'));
    await waitFor(() => expect(screen.getByTestId('auth-state')).toHaveTextContent('authenticated'));

    fireEvent.click(screen.getByText('change'));
    await waitFor(() => expect(screen.getByTestId('auth-state')).toHaveTextContent('anonymous'));
    expect(mockApi.changePassword).toHaveBeenCalledWith({ currentPassword: 'old', newPassword: 'new' });
  });
});