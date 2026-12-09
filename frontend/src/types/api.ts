export interface User {
  id: string;
  email: string;
  fullName: string;
  roles: string[];
  permissions: string[];
  mustChangePassword: boolean;
}

export interface AuthUser {
  id: string;
  email: string;
  roles: string[];
  permissions: string[];
  mustChangePassword: boolean;
}

export interface DepartmentSummary {
  id: string;
  name: string;
  code: string;
}

export interface RoleOption {
  id: string;
  name: string;
  description: string;
}

export interface ManagedUser {
  id: string;
  employeeCode: string;
  email: string;
  fullName: string;
  departmentId: string | null;
  department: DepartmentSummary | null;
  isActive: boolean;
  mustChangePassword: boolean;
  deactivatedAt: string | null;
  lastLoginAt: string | null;
  roles: string[];
  createdAt: string;
  updatedAt: string;
}

export interface ListUsersParams {
  page?: number;
  pageSize?: number;
  q?: string;
  isActive?: 'true' | 'false';
  role?: string;
  departmentId?: string;
}

export interface PaginatedUsersResponse {
  items: ManagedUser[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export interface CreateUserRequest {
  employeeCode: string;
  email: string;
  fullName: string;
  departmentId?: string | null;
  password: string;
  roleIds?: string[];
}

export interface UpdateUserRequest {
  employeeCode?: string;
  email?: string;
  fullName?: string;
  departmentId?: string | null;
  isActive?: boolean;
}

export interface ReplaceUserRolesRequest {
  roleIds: string[];
}

export interface LoginRequest {
  email: string;
  password: string;
}

export interface LoginResponse {
  accessToken: string;
  user: User;
}

export interface RefreshResponse {
  accessToken: string;
  user: User;
}

export interface ChangePasswordRequest {
  currentPassword: string;
  newPassword: string;
}

export interface ApiSuccess<T> {
  success: true;
  data: T;
}

export interface ApiError {
  success: false;
  error: {
    code: string;
    message: string;
    requestId: string;
    details?: Array<{ field?: string; message: string }>;
  };
}

export type PolicyVisibility = 'PUBLIC_INTERNAL' | 'RESTRICTED_DEPARTMENT';

export type PolicyVersionStatus =
  | 'DRAFT'
  | 'IN_REVIEW'
  | 'REVISION_REQUIRED'
  | 'PENDING_APPROVAL'
  | 'APPROVED'
  | 'SCHEDULED_PUBLICATION'
  | 'PUBLISHED'
  | 'SUPERSEDED'
  | 'ARCHIVED';

export interface DepartmentOption {
  id: string;
  name: string;
  code: string;
  description: string | null;
  isActive: boolean;
}

export interface CategoryOption {
  id: string;
  name: string;
  code: string;
  description: string | null;
  isActive: boolean;
}

export interface PolicyOwnerSummary {
  id: string;
  fullName: string;
  email: string;
  employeeCode: string;
}

export interface PolicyVersionSummary {
  id: string;
  versionNumber: number;
  versionLabel: string;
  title: string;
  status: PolicyVersionStatus;
  effectiveDate: string | null;
  publishedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PolicySummary {
  id: string;
  policyCode: string;
  title: string;
  categoryId: string;
  owningDepartmentId: string;
  ownerId: string;
  visibility: PolicyVisibility;
  reviewFrequencyMonths: number;
  nextReviewDate: string | null;
  isArchived: boolean;
  archivedAt: string | null;
  archivedBy: string | null;
  archiveReason: string | null;
  createdAt: string;
  updatedAt: string;
  category: { id: string; name: string; code: string };
  owningDepartment: { id: string; name: string; code: string };
  owner: PolicyOwnerSummary;
  versions: PolicyVersionSummary[];
}

export interface PolicyReviewRecord {
  id: string;
  roundNumber: number;
  reviewerId: string;
  assignmentStatus: 'ACTIVE' | 'REASSIGNED' | 'CANCELLED';
  decision: 'PENDING' | 'APPROVED' | 'CHANGES_REQUESTED';
  comments: string | null;
  reviewedAt: string | null;
  createdAt: string;
  reviewer: { id: string; fullName: string; email: string };
}

export interface PolicyApprovalRecord {
  id: string;
  roundNumber: number;
  approverId: string;
  assignmentStatus: 'QUEUED' | 'ACTIVE' | 'REASSIGNED' | 'CANCELLED';
  decision: 'PENDING' | 'APPROVED' | 'REJECTED';
  comments: string | null;
  activatedAt: string | null;
  decidedAt: string | null;
  createdAt: string;
  approver: { id: string; fullName: string; email: string };
}

export interface PolicyVersionDocumentRecord {
  id: string;
  displayOrder: number;
  attachedAt: string;
  document: {
    id: string;
    originalFilename: string;
    mimeType: string;
    sizeBytes: number;
    createdAt: string;
  };
}

export interface PolicyVersionDetail {
  id: string;
  policyId: string;
  versionNumber: number;
  versionLabel: string;
  title: string;
  summary: string;
  content: string;
  status: PolicyVersionStatus;
  reviewRound: number;
  requiresAcknowledgment: boolean;
  acknowledgmentWaiverReason: string | null;
  acknowledgmentWaivedBy: string | null;
  acknowledgmentWaivedAt: string | null;
  acknowledgmentDueDays: number;
  effectiveDate: string | null;
  expiryDate: string | null;
  changeNotes: string | null;
  createdBy: string;
  scheduledBy: string | null;
  scheduledAt: string | null;
  publishedBy: string | null;
  publishedAt: string | null;
  createdAt: string;
  updatedAt: string;
  policy: {
    id: string;
    policyCode: string;
    title: string;
    ownerId: string;
    owningDepartmentId: string;
    visibility: PolicyVisibility;
    isArchived: boolean;
    category: { id: string; name: string; code: string };
    owningDepartment: { id: string; name: string; code: string };
    owner: PolicyOwnerSummary;
  };
  reviews: PolicyReviewRecord[];
  approvals: PolicyApprovalRecord[];
  documents: PolicyVersionDocumentRecord[];
}

export interface ListPoliciesParams {
  page?: number;
  pageSize?: number;
  q?: string;
  categoryId?: string;
  owningDepartmentId?: string;
  ownerId?: string;
  visibility?: PolicyVisibility;
  status?: PolicyVersionStatus;
  isArchived?: 'true' | 'false';
}

export interface PaginatedPoliciesResponse {
  items: PolicySummary[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export interface CreatePolicyRequest {
  policyCode: string;
  title: string;
  categoryId: string;
  owningDepartmentId: string;
  ownerId?: string;
  visibility: PolicyVisibility;
  reviewFrequencyMonths: number;
  summary: string;
  content: string;
  acknowledgmentDueDays: number;
  changeNotes?: string;
}

export interface UpdatePolicyRequest {
  title?: string;
  categoryId?: string;
  owningDepartmentId?: string;
  ownerId?: string;
  visibility?: PolicyVisibility;
  reviewFrequencyMonths?: number;
}

export interface CreatePolicyVersionRequest {
  title?: string;
  summary?: string;
  content?: string;
  acknowledgmentDueDays?: number;
  changeNotes?: string;
}

export interface UpdatePolicyVersionRequest {
  title?: string;
  summary?: string;
  content?: string;
  acknowledgmentDueDays?: number;
  changeNotes?: string | null;
}

export interface SubmitReviewRequest {
  reviewerIds: string[];
  approverIds: string[];
}

export interface SubmitReviewDecisionRequest {
  decision: 'APPROVED' | 'CHANGES_REQUESTED';
  comments?: string;
}

export interface SubmitApprovalDecisionRequest {
  decision: 'APPROVED' | 'REJECTED';
  comments?: string;
}

export interface ArchivePolicyRequest {
  reason: string;
}

export type ApiResponse<T> = ApiSuccess<T> | ApiError;
