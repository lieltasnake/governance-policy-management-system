import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PoliciesPage } from './PoliciesPage';
import type {
  CategoryOption,
  DepartmentOption,
  ManagedUser,
  PolicySummary,
  PolicyVersionDetail,
  User,
} from '../types/api';

const { mockUseAuth, mockApi } = vi.hoisted(() => ({
  mockUseAuth: vi.fn(),
  mockApi: {
    listPolicies: vi.fn(),
    getPolicy: vi.fn(),
    createPolicy: vi.fn(),
    updatePolicy: vi.fn(),
    archivePolicy: vi.fn(),
    listPolicyVersions: vi.fn(),
    createPolicyVersion: vi.fn(),
    updatePolicyVersion: vi.fn(),
    submitVersionForReview: vi.fn(),
    submitReviewDecision: vi.fn(),
    submitApprovalDecision: vi.fn(),
    listCategories: vi.fn(),
    listDepartments: vi.fn(),
    listUsers: vi.fn(),
  },
}));

vi.mock('../context/AuthContext', () => ({
  useAuth: mockUseAuth,
}));

vi.mock('../lib/api', () => ({
  api: mockApi,
}));

const CAT_ID = '11111111-1111-4111-8111-111111111111';
const DEPT_ID = '22222222-2222-4222-8222-222222222222';
const OWNER_ID = '33333333-3333-4333-8333-333333333333';
const REVIEWER_ID = '44444444-4444-4444-8444-444444444444';
const APPROVER_ID = '55555555-5555-4555-8555-555555555555';
const POLICY_ID = '66666666-6666-4666-8666-666666666666';
const VERSION_ID = '77777777-7777-4777-8777-777777777777';

const CATEGORIES: CategoryOption[] = [
  { id: CAT_ID, name: 'Information Security', code: 'SEC', description: null, isActive: true },
];

const DEPARTMENTS: DepartmentOption[] = [
  { id: DEPT_ID, name: 'IT Security', code: 'ITSEC', description: null, isActive: true },
];

const OWNER_USER: User = {
  id: OWNER_ID,
  email: 'owner@gpms.local',
  fullName: 'Policy Owner',
  roles: ['POLICY_OWNER', 'EMPLOYEE'],
  permissions: ['policy:read', 'policy:create', 'policy:edit', 'policy:submit_review'],
  mustChangePassword: false,
};

const EMPLOYEE_USER: User = {
  id: '88888888-8888-4888-8888-888888888888',
  email: 'emp@gpms.local',
  fullName: 'Employee User',
  roles: ['EMPLOYEE'],
  permissions: ['policy:read', 'policy:acknowledge'],
  mustChangePassword: false,
};

const REVIEWER_USER: User = {
  id: REVIEWER_ID,
  email: 'rev@gpms.local',
  fullName: 'Reviewer User',
  roles: ['REVIEWER', 'EMPLOYEE'],
  permissions: ['policy:read', 'policy:review'],
  mustChangePassword: false,
};

const GOV_ADMIN_USER: User = {
  id: '99999999-9999-4999-8999-999999999999',
  email: 'gov@gpms.local',
  fullName: 'Governance Admin',
  roles: ['GOVERNANCE_ADMIN', 'EMPLOYEE'],
  permissions: ['policy:read_all', 'policy:archive', 'user:read'],
  mustChangePassword: false,
};

const SAMPLE_POLICY: PolicySummary = {
  id: POLICY_ID,
  policyCode: 'POL-SEC-001',
  title: 'Access Control Policy',
  categoryId: CAT_ID,
  owningDepartmentId: DEPT_ID,
  ownerId: OWNER_ID,
  visibility: 'PUBLIC_INTERNAL',
  reviewFrequencyMonths: 12,
  nextReviewDate: null,
  isArchived: false,
  archivedAt: null,
  archivedBy: null,
  archiveReason: null,
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-09T00:00:00.000Z',
  category: { id: CAT_ID, name: 'Information Security', code: 'SEC' },
  owningDepartment: { id: DEPT_ID, name: 'IT Security', code: 'ITSEC' },
  owner: { id: OWNER_ID, fullName: 'Policy Owner', email: 'owner@gpms.local', employeeCode: 'OWN-1' },
  versions: [
    {
      id: VERSION_ID,
      versionNumber: 1,
      versionLabel: '1.0',
      title: 'Access Control Policy',
      status: 'DRAFT',
      effectiveDate: null,
      publishedAt: null,
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-09T00:00:00.000Z',
    },
  ],
};

const SAMPLE_VERSION_DETAIL: PolicyVersionDetail = {
  id: VERSION_ID,
  policyId: POLICY_ID,
  versionNumber: 1,
  versionLabel: '1.0',
  title: 'Access Control Policy',
  summary: 'Controls for system access',
  content: 'MFA is mandatory for all accounts.',
  status: 'DRAFT',
  reviewRound: 0,
  requiresAcknowledgment: true,
  acknowledgmentWaiverReason: null,
  acknowledgmentWaivedBy: null,
  acknowledgmentWaivedAt: null,
  acknowledgmentDueDays: 30,
  effectiveDate: null,
  expiryDate: null,
  changeNotes: null,
  createdBy: OWNER_ID,
  scheduledBy: null,
  scheduledAt: null,
  publishedBy: null,
  publishedAt: null,
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-09T00:00:00.000Z',
  policy: {
    id: POLICY_ID,
    policyCode: 'POL-SEC-001',
    title: 'Access Control Policy',
    ownerId: OWNER_ID,
    owningDepartmentId: DEPT_ID,
    visibility: 'PUBLIC_INTERNAL',
    isArchived: false,
    category: { id: CAT_ID, name: 'Information Security', code: 'SEC' },
    owningDepartment: { id: DEPT_ID, name: 'IT Security', code: 'ITSEC' },
    owner: { id: OWNER_ID, fullName: 'Policy Owner', email: 'owner@gpms.local', employeeCode: 'OWN-1' },
  },
  reviews: [],
  approvals: [],
  documents: [],
};

describe('PoliciesPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockApi.listCategories.mockResolvedValue(CATEGORIES);
    mockApi.listDepartments.mockResolvedValue(DEPARTMENTS);
    mockApi.listUsers.mockResolvedValue({ items: [] as ManagedUser[], page: 1, pageSize: 100, total: 0, totalPages: 1 });
    mockApi.listPolicies.mockResolvedValue({
      items: [SAMPLE_POLICY],
      page: 1,
      pageSize: 10,
      total: 1,
      totalPages: 1,
    });
    mockApi.getPolicy.mockResolvedValue(SAMPLE_POLICY);
    mockApi.listPolicyVersions.mockResolvedValue([SAMPLE_VERSION_DETAIL]);
  });

  it('blocks users without policy:read or policy:read_all', async () => {
    mockUseAuth.mockReturnValue({
      user: { ...EMPLOYEE_USER, permissions: [] },
      isLoading: false,
    });

    render(<PoliciesPage />);

    expect(await screen.findByText('Access Restricted')).toBeInTheDocument();
    expect(mockApi.listPolicies).not.toHaveBeenCalled();
  });

  it('renders read-only view for EMPLOYEE without Create or Edit buttons', async () => {
    mockUseAuth.mockReturnValue({ user: EMPLOYEE_USER, isLoading: false });

    render(<PoliciesPage />);

    expect(await screen.findByText('Access Control Policy')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Create Policy/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Edit Access Control Policy/i })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /View details for Access Control Policy/i })).toBeInTheDocument();
  });

  it('supports filters, pagination, creating a policy, and submitting a draft for review', async () => {
    mockUseAuth.mockReturnValue({ user: OWNER_USER, isLoading: false });
    mockApi.listPolicies.mockResolvedValue({
      items: [SAMPLE_POLICY],
      page: 1,
      pageSize: 10,
      total: 25,
      totalPages: 3,
    });
    mockApi.createPolicy.mockResolvedValue(SAMPLE_POLICY);
    mockApi.submitVersionForReview.mockResolvedValue({
      ...SAMPLE_VERSION_DETAIL,
      status: 'IN_REVIEW',
      reviewRound: 1,
    });

    render(<PoliciesPage />);
    expect(await screen.findByText('Access Control Policy')).toBeInTheDocument();

    // Filters & pagination
    fireEvent.change(screen.getByLabelText('Filter by category'), { target: { value: CAT_ID } });
    await waitFor(() =>
      expect(mockApi.listPolicies).toHaveBeenLastCalledWith(
        expect.objectContaining({ categoryId: CAT_ID, page: 1 }),
      ),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Next page' }));
    await waitFor(() =>
      expect(mockApi.listPolicies).toHaveBeenLastCalledWith(expect.objectContaining({ page: 2 })),
    );

    // Create Policy modal
    fireEvent.click(screen.getByRole('button', { name: /Create Policy/i }));
    const createDialog = await screen.findByRole('dialog');
    fireEvent.change(within(createDialog).getByLabelText('Policy Code'), {
      target: { value: 'POL-SEC-002' },
    });
    fireEvent.change(within(createDialog).getByLabelText('Policy Title'), {
      target: { value: 'New Policy' },
    });
    fireEvent.change(within(createDialog).getByLabelText(/Summary/i), {
      target: { value: 'Policy summary' },
    });
    fireEvent.change(within(createDialog).getByLabelText(/Policy Content/i), {
      target: { value: 'Policy body content' },
    });
    fireEvent.click(within(createDialog).getByRole('button', { name: 'Create Policy' }));

    await waitFor(() => expect(mockApi.createPolicy).toHaveBeenCalledTimes(1));
    expect(await screen.findByText(/was created with v1.0 Draft/i)).toBeInTheDocument();

    // Open details -> Submit for Review
    fireEvent.click(screen.getByRole('button', { name: 'View details for Access Control Policy' }));
    const detailsDialog = await screen.findByRole('dialog');
    const submitBtn = await within(detailsDialog).findByRole('button', {
      name: /Submit for Review/i,
    });
    fireEvent.click(submitBtn);

    const submitDialog = await screen.findByRole('dialog');
    fireEvent.change(within(submitDialog).getByLabelText(/Reviewer User IDs/i), {
      target: { value: REVIEWER_ID },
    });
    fireEvent.change(within(submitDialog).getByLabelText(/Approver User IDs/i), {
      target: { value: APPROVER_ID },
    });
    fireEvent.click(within(submitDialog).getByRole('button', { name: /Confirm & Submit/i }));

    await waitFor(() =>
      expect(mockApi.submitVersionForReview).toHaveBeenCalledWith(VERSION_ID, {
        reviewerIds: [REVIEWER_ID],
        approverIds: [APPROVER_ID],
      }),
    );
    expect(await screen.findByText(/submitted for review \(Round 1\)/i)).toBeInTheDocument();
  });

  it('allows assigned REVIEWER to submit a review decision from PolicyDetailsModal', async () => {
    mockUseAuth.mockReturnValue({ user: REVIEWER_USER, isLoading: false });
    mockApi.listPolicyVersions.mockResolvedValue([
      {
        ...SAMPLE_VERSION_DETAIL,
        status: 'IN_REVIEW',
        reviewRound: 1,
        reviews: [
          {
            id: 'rev-1',
            roundNumber: 1,
            reviewerId: REVIEWER_ID,
            assignmentStatus: 'ACTIVE',
            decision: 'PENDING',
            comments: null,
            reviewedAt: null,
            createdAt: '2026-12-09T00:00:00.000Z',
            reviewer: { id: REVIEWER_ID, fullName: 'Reviewer User', email: 'rev@gpms.local' },
          },
        ],
      },
    ]);
    mockApi.submitReviewDecision.mockResolvedValue({ ...SAMPLE_VERSION_DETAIL, status: 'PENDING_APPROVAL' });

    render(<PoliciesPage />);
    expect(await screen.findByText('Access Control Policy')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'View details for Access Control Policy' }));
    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByText('Your Review Decision is Required')).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole('button', { name: /Approve Review/i }));
    await waitFor(() =>
      expect(mockApi.submitReviewDecision).toHaveBeenCalledWith(VERSION_ID, {
        decision: 'APPROVED',
        comments: undefined,
      }),
    );
  });

  it('allows GOVERNANCE_ADMIN to archive a policy with confirmation and reason', async () => {
    mockUseAuth.mockReturnValue({ user: GOV_ADMIN_USER, isLoading: false });
    mockApi.archivePolicy.mockResolvedValue({ ...SAMPLE_POLICY, isArchived: true });

    render(<PoliciesPage />);
    expect(await screen.findByText('Access Control Policy')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'View details for Access Control Policy' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(await within(dialog).findByRole('button', { name: /Archive Policy/i }));

    fireEvent.change(within(dialog).getByPlaceholderText(/Enter mandatory archive reason/i), {
      target: { value: 'Replaced by updated corporate policy' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: /Confirm Archive/i }));

    await waitFor(() =>
      expect(mockApi.archivePolicy).toHaveBeenCalledWith(POLICY_ID, {
        reason: 'Replaced by updated corporate policy',
      }),
    );
  });

  it('displays error alert when listPolicies fails', async () => {
    mockUseAuth.mockReturnValue({ user: OWNER_USER, isLoading: false });
    mockApi.listPolicies.mockRejectedValue(new Error('Backend unavailable'));

    render(<PoliciesPage />);

    expect(await screen.findByText('Backend unavailable')).toBeInTheDocument();
  });
});
