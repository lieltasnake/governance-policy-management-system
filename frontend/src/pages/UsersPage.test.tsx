import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { UsersPage } from './UsersPage';
import type { ManagedUser, RoleOption, User } from '../types/api';

const { mockUseAuth, mockApi } = vi.hoisted(() => ({
  mockUseAuth: vi.fn(),
  mockApi: {
    listUsers: vi.fn(),
    getUser: vi.fn(),
    createUser: vi.fn(),
    updateUser: vi.fn(),
    replaceUserRoles: vi.fn(),
    listRoles: vi.fn(),
  },
}));

vi.mock('../context/AuthContext', () => ({
  useAuth: mockUseAuth,
}));

vi.mock('../lib/api', () => ({
  api: mockApi,
}));

const ROLES: RoleOption[] = [
  { id: '11111111-1111-4111-8111-111111111111', name: 'EMPLOYEE', description: 'Baseline employee' },
  { id: '22222222-2222-4222-8222-222222222222', name: 'SUPER_ADMIN', description: 'System administrator' },
  { id: '33333333-3333-4333-8333-333333333333', name: 'REVIEWER', description: 'Policy reviewer' },
];

const SUPER_ADMIN_USER: User = {
  id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  email: 'admin@gpms.local',
  fullName: 'System Admin',
  roles: ['SUPER_ADMIN', 'EMPLOYEE'],
  permissions: ['user:read', 'user:manage', 'role:assign'],
  mustChangePassword: false,
};

const GOV_ADMIN_USER: User = {
  id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
  email: 'gov@gpms.local',
  fullName: 'Governance Admin',
  roles: ['GOVERNANCE_ADMIN', 'EMPLOYEE'],
  permissions: ['user:read'],
  mustChangePassword: false,
};

const EMPLOYEE_ONLY_USER: User = {
  id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
  email: 'emp@gpms.local',
  fullName: 'Regular Employee',
  roles: ['EMPLOYEE'],
  permissions: ['policy:read', 'policy:acknowledge'],
  mustChangePassword: false,
};

const SAMPLE_USERS: ManagedUser[] = [
  {
    id: SUPER_ADMIN_USER.id,
    employeeCode: 'SYS-001',
    email: 'admin@gpms.local',
    fullName: 'System Admin',
    departmentId: null,
    department: null,
    isActive: true,
    mustChangePassword: false,
    deactivatedAt: null,
    lastLoginAt: '2026-12-09T08:00:00.000Z',
    roles: ['SUPER_ADMIN', 'EMPLOYEE'],
    createdAt: '2026-12-01T08:00:00.000Z',
    updatedAt: '2026-12-01T08:00:00.000Z',
  },
  {
    id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
    employeeCode: 'EMP-042',
    email: 'jane.doe@gpms.local',
    fullName: 'Jane Doe',
    departmentId: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
    department: {
      id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
      name: 'Information Security',
      code: 'SEC',
    },
    isActive: true,
    mustChangePassword: true,
    deactivatedAt: null,
    lastLoginAt: null,
    roles: ['EMPLOYEE', 'REVIEWER'],
    createdAt: '2026-12-02T08:00:00.000Z',
    updatedAt: '2026-12-02T08:00:00.000Z',
  },
];

describe('UsersPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockApi.listRoles.mockResolvedValue(ROLES);
    mockApi.listUsers.mockResolvedValue({
      items: SAMPLE_USERS,
      page: 1,
      pageSize: 10,
      total: 2,
      totalPages: 1,
    });
  });

  it('blocks users without user:read permission and does not call /users', async () => {
    mockUseAuth.mockReturnValue({ user: EMPLOYEE_ONLY_USER, isLoading: false });

    render(<UsersPage />);

    expect(await screen.findByText('Access Restricted')).toBeInTheDocument();
    expect(mockApi.listUsers).not.toHaveBeenCalled();
  });

  it('allows GOVERNANCE_ADMIN (user:read only) to view users without management actions', async () => {
    mockUseAuth.mockReturnValue({ user: GOV_ADMIN_USER, isLoading: false });

    render(<UsersPage />);

    expect(await screen.findByText('Jane Doe')).toBeInTheDocument();
    expect(within(screen.getByRole('table')).getByText('Information Security')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Create User/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Manage roles/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Edit Jane Doe/i })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /View details for Jane Doe/i })).toBeInTheDocument();
  });

  it('supports search, status/role filters, and pagination', async () => {
    mockUseAuth.mockReturnValue({ user: SUPER_ADMIN_USER, isLoading: false });
    mockApi.listUsers.mockResolvedValue({
      items: SAMPLE_USERS,
      page: 1,
      pageSize: 10,
      total: 25,
      totalPages: 3,
    });

    render(<UsersPage />);
    expect(await screen.findByText('Jane Doe')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Filter by status'), { target: { value: 'true' } });
    await waitFor(() =>
      expect(mockApi.listUsers).toHaveBeenLastCalledWith(
        expect.objectContaining({ isActive: 'true', page: 1 }),
      ),
    );

    fireEvent.change(screen.getByLabelText('Filter by role'), { target: { value: 'REVIEWER' } });
    await waitFor(() =>
      expect(mockApi.listUsers).toHaveBeenLastCalledWith(
        expect.objectContaining({ role: 'REVIEWER', page: 1 }),
      ),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Next page' }));
    await waitFor(() =>
      expect(mockApi.listUsers).toHaveBeenLastCalledWith(
        expect.objectContaining({ page: 2 }),
      ),
    );
  });

  it('validates and creates a user via POST /users with EMPLOYEE role locked', async () => {
    mockUseAuth.mockReturnValue({ user: SUPER_ADMIN_USER, isLoading: false });
    mockApi.createUser.mockResolvedValue({
      ...SAMPLE_USERS[1],
      id: 'ffffffff-ffff-4fff-8fff-ffffffffffff',
      fullName: 'New Officer',
      email: 'officer@gpms.local',
      employeeCode: 'EMP-099',
    });

    render(<UsersPage />);
    expect(await screen.findByText('Jane Doe')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Create User/i }));
    const dialog = await screen.findByRole('dialog');

    fireEvent.click(within(dialog).getByRole('button', { name: 'Create User' }));
    expect(await within(dialog).findByText('Full name is required')).toBeInTheDocument();

    fireEvent.change(within(dialog).getByLabelText('Full Name'), { target: { value: 'New Officer' } });
    fireEvent.change(within(dialog).getByLabelText('Employee Code'), { target: { value: 'EMP-099' } });
    fireEvent.change(within(dialog).getByLabelText('Email Address'), { target: { value: 'officer@gpms.local' } });
    fireEvent.change(within(dialog).getByLabelText('Temporary Password'), {
      target: { value: 'StrongTempPass123!' },
    });

    fireEvent.click(within(dialog).getByRole('button', { name: 'Create User' }));

    await waitFor(() =>
      expect(mockApi.createUser).toHaveBeenCalledWith({
        fullName: 'New Officer',
        employeeCode: 'EMP-099',
        email: 'officer@gpms.local',
        departmentId: null,
        password: 'StrongTempPass123!',
        roleIds: [ROLES[0]!.id],
      }),
    );

    expect(await screen.findByText(/New Officer \(officer@gpms.local\) was created/i)).toBeInTheDocument();
  });

  it('opens user details, edits user, manages roles, and deactivates non-self user', async () => {
    mockUseAuth.mockReturnValue({ user: SUPER_ADMIN_USER, isLoading: false });
    mockApi.getUser.mockResolvedValue(SAMPLE_USERS[1]);
    mockApi.updateUser.mockResolvedValue({ ...SAMPLE_USERS[1], isActive: false });
    mockApi.replaceUserRoles.mockResolvedValue({ ...SAMPLE_USERS[1], roles: ['EMPLOYEE'] });

    render(<UsersPage />);
    expect(await screen.findByText('Jane Doe')).toBeInTheDocument();

    // Self-deactivation button must not be rendered for currentUser
    expect(screen.queryByRole('button', { name: 'Deactivate System Admin' })).not.toBeInTheDocument();

    // Details modal
    fireEvent.click(screen.getByRole('button', { name: 'View details for Jane Doe' }));
    await waitFor(() => expect(mockApi.getUser).toHaveBeenCalledWith(SAMPLE_USERS[1]!.id));
    const detailsDialog = await screen.findByRole('dialog');
    expect(within(detailsDialog).getByText('EMP-042')).toBeInTheDocument();
    fireEvent.click(within(detailsDialog).getByRole('button', { name: 'Close' }));

    // Role assignment modal
    fireEvent.click(screen.getByRole('button', { name: 'Manage roles for Jane Doe' }));
    const rolesDialog = await screen.findByRole('dialog');
    const employeeCheckbox = within(rolesDialog).getAllByRole('checkbox')[0]!;
    expect(employeeCheckbox).toBeDisabled();
    fireEvent.click(within(rolesDialog).getByRole('button', { name: 'Save Roles' }));
    await waitFor(() =>
      expect(mockApi.replaceUserRoles).toHaveBeenCalledWith(SAMPLE_USERS[1]!.id, {
        roleIds: expect.arrayContaining([ROLES[0]!.id]),
      }),
    );

    // Deactivate confirmation modal
    fireEvent.click(screen.getByRole('button', { name: 'Deactivate Jane Doe' }));
    const statusDialog = await screen.findByRole('dialog');
    fireEvent.click(within(statusDialog).getByRole('button', { name: 'Confirm Deactivate' }));
    await waitFor(() =>
      expect(mockApi.updateUser).toHaveBeenCalledWith(SAMPLE_USERS[1]!.id, { isActive: false }),
    );
  });

  it('displays API error state when fetching users fails', async () => {
    mockUseAuth.mockReturnValue({ user: SUPER_ADMIN_USER, isLoading: false });
    mockApi.listUsers.mockRejectedValue(new Error('Network error loading users'));

    render(<UsersPage />);

    expect(await screen.findByText('Network error loading users')).toBeInTheDocument();
  });
});
