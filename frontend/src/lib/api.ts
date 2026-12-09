import axios, { type AxiosError, type AxiosInstance, type InternalAxiosRequestConfig } from 'axios';
import type {
  ApiError,
  ApiResponse,
  ArchivePolicyRequest,
  CategoryOption,
  ChangePasswordRequest,
  CreatePolicyRequest,
  CreatePolicyVersionRequest,
  CreateUserRequest,
  DepartmentOption,
  ListPoliciesParams,
  ListUsersParams,
  LoginRequest,
  LoginResponse,
  ManagedUser,
  PaginatedPoliciesResponse,
  PaginatedUsersResponse,
  PolicySummary,
  PolicyVersionDetail,
  RefreshResponse,
  ReplaceUserRolesRequest,
  RoleOption,
  SubmitApprovalDecisionRequest,
  SubmitReviewDecisionRequest,
  SubmitReviewRequest,
  UpdatePolicyRequest,
  UpdatePolicyVersionRequest,
  UpdateUserRequest,
  User,
} from '../types/api';

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL ?? '/api/v1';

function extractApiErrorMessage(err: unknown, fallback: string): string {
  if (axios.isAxiosError(err)) {
    const data = err.response?.data as ApiError | undefined;
    if (data && data.success === false && data.error) {
      const detailText = data.error.details
        ?.map((d) => (d.field ? `${d.field}: ${d.message}` : d.message))
        .join('; ');
      return detailText ? `${data.error.message} (${detailText})` : data.error.message;
    }
    if (err.message) {
      return err.message;
    }
  }
  if (err instanceof Error && err.message) {
    return err.message;
  }
  return fallback;
}

class ApiClient {
  private client: AxiosInstance;
  private accessToken: string | null = null;
  private refreshPromise: Promise<string> | null = null;

  constructor() {
    this.client = axios.create({
      baseURL: API_BASE_URL,
      headers: {
        'Content-Type': 'application/json',
      },
      withCredentials: true, // Enable cookie support
    });

    this.client.interceptors.request.use(
      (config: InternalAxiosRequestConfig) => {
        if (this.accessToken && config.headers) {
          config.headers.Authorization = `Bearer ${this.accessToken}`;
        }
        return config;
      },
      (error) => Promise.reject(error)
    );

    this.client.interceptors.response.use(
      (response) => response,
      async (error: AxiosError<ApiResponse<unknown>>) => {
        const originalRequest = error.config as InternalAxiosRequestConfig & { _retry?: boolean };

        if (error.response?.status === 401 && !originalRequest._retry && !originalRequest.url?.includes('/auth/')) {
          originalRequest._retry = true;

          try {
            const newAccessToken = await this.refreshAccessToken();
            if (originalRequest.headers) {
              originalRequest.headers.Authorization = `Bearer ${newAccessToken}`;
            }
            return this.client(originalRequest);
          } catch {
            this.clearTokens();
            window.location.href = '/login';
            return Promise.reject(error);
          }
        }

        const responseData = error.response?.data as ApiResponse<unknown> | undefined;
        if (error.response?.status === 403 && responseData && !responseData.success && responseData.error?.code === 'PASSWORD_CHANGE_REQUIRED') {
          window.location.href = '/change-password';
          return Promise.reject(error);
        }

        return Promise.reject(error);
      }
    );
  }

  private setAccessToken(token: string): void {
    this.accessToken = token;
  }

  private clearTokens(): void {
    this.accessToken = null;
  }

  private async refreshAccessToken(): Promise<string> {
    if (this.refreshPromise) {
      return this.refreshPromise;
    }

    this.refreshPromise = (async () => {
      try {
        // Refresh token is sent automatically via HttpOnly cookie
        const response = await this.client.post<ApiResponse<RefreshResponse>>('/auth/refresh', {});
        if (!response.data.success) {
          throw new Error(response.data.error.message);
        }
        this.setAccessToken(response.data.data.accessToken);
        return response.data.data.accessToken;
      } finally {
        this.refreshPromise = null;
      }
    })();

    return this.refreshPromise;
  }

  async login(credentials: LoginRequest): Promise<LoginResponse> {
    const response = await this.client.post<ApiResponse<LoginResponse>>('/auth/login', credentials);
    if (!response.data.success) {
      throw new Error(response.data.error.message);
    }
    this.setAccessToken(response.data.data.accessToken);
    // Refresh token is set as HttpOnly cookie by backend
    return response.data.data;
  }

  async logout(): Promise<void> {
    try {
      // Refresh token is sent automatically via HttpOnly cookie
      await this.client.post<ApiResponse<{ message: string }>>('/auth/logout', {});
    } catch {
      // Ignore logout errors
    }
    this.clearTokens();
  }

  async getMe(): Promise<User> {
    const response = await this.client.get<ApiResponse<User>>('/auth/me');
    if (!response.data.success) {
      throw new Error(response.data.error.message);
    }
    return response.data.data;
  }

  async changePassword(data: ChangePasswordRequest): Promise<void> {
    const response = await this.client.patch<ApiResponse<{ message: string }>>('/auth/change-password', data);
    if (!response.data.success) {
      throw new Error(response.data.error.message);
    }
    this.clearTokens();
  }

  async listUsers(params: ListUsersParams = {}): Promise<PaginatedUsersResponse> {
    try {
      const response = await this.client.get<ApiResponse<PaginatedUsersResponse>>('/users', { params });
      if (!response.data.success) {
        throw new Error(response.data.error.message);
      }
      return response.data.data;
    } catch (err) {
      throw new Error(extractApiErrorMessage(err, 'Failed to load users'));
    }
  }

  async getUser(id: string): Promise<ManagedUser> {
    try {
      const response = await this.client.get<ApiResponse<ManagedUser>>(`/users/${id}`);
      if (!response.data.success) {
        throw new Error(response.data.error.message);
      }
      return response.data.data;
    } catch (err) {
      throw new Error(extractApiErrorMessage(err, 'Failed to load user details'));
    }
  }

  async createUser(data: CreateUserRequest): Promise<ManagedUser> {
    try {
      const response = await this.client.post<ApiResponse<ManagedUser>>('/users', data);
      if (!response.data.success) {
        throw new Error(response.data.error.message);
      }
      return response.data.data;
    } catch (err) {
      throw new Error(extractApiErrorMessage(err, 'Failed to create user'));
    }
  }

  async updateUser(id: string, data: UpdateUserRequest): Promise<ManagedUser> {
    try {
      const response = await this.client.patch<ApiResponse<ManagedUser>>(`/users/${id}`, data);
      if (!response.data.success) {
        throw new Error(response.data.error.message);
      }
      return response.data.data;
    } catch (err) {
      throw new Error(extractApiErrorMessage(err, 'Failed to update user'));
    }
  }

  async replaceUserRoles(id: string, data: ReplaceUserRolesRequest): Promise<ManagedUser> {
    try {
      const response = await this.client.put<ApiResponse<ManagedUser>>(`/users/${id}/roles`, data);
      if (!response.data.success) {
        throw new Error(response.data.error.message);
      }
      return response.data.data;
    } catch (err) {
      throw new Error(extractApiErrorMessage(err, 'Failed to update user roles'));
    }
  }

  async listRoles(): Promise<RoleOption[]> {
    try {
      const response = await this.client.get<ApiResponse<RoleOption[]>>('/roles');
      if (!response.data.success) {
        throw new Error(response.data.error.message);
      }
      return response.data.data;
    } catch (err) {
      throw new Error(extractApiErrorMessage(err, 'Failed to load roles'));
    }
  }

  async listDepartments(params: { isActive?: 'true' | 'false'; q?: string } = {}): Promise<DepartmentOption[]> {
    try {
      const response = await this.client.get<ApiResponse<DepartmentOption[]>>('/departments', { params });
      if (!response.data.success) {
        throw new Error(response.data.error.message);
      }
      return response.data.data;
    } catch (err) {
      throw new Error(extractApiErrorMessage(err, 'Failed to load departments'));
    }
  }

  async listCategories(params: { isActive?: 'true' | 'false'; q?: string } = {}): Promise<CategoryOption[]> {
    try {
      const response = await this.client.get<ApiResponse<CategoryOption[]>>('/categories', { params });
      if (!response.data.success) {
        throw new Error(response.data.error.message);
      }
      return response.data.data;
    } catch (err) {
      throw new Error(extractApiErrorMessage(err, 'Failed to load categories'));
    }
  }

  async listPolicies(params: ListPoliciesParams = {}): Promise<PaginatedPoliciesResponse> {
    try {
      const response = await this.client.get<ApiResponse<PaginatedPoliciesResponse>>('/policies', { params });
      if (!response.data.success) {
        throw new Error(response.data.error.message);
      }
      return response.data.data;
    } catch (err) {
      throw new Error(extractApiErrorMessage(err, 'Failed to load policies'));
    }
  }

  async getPolicy(id: string): Promise<PolicySummary> {
    try {
      const response = await this.client.get<ApiResponse<PolicySummary>>(`/policies/${id}`);
      if (!response.data.success) {
        throw new Error(response.data.error.message);
      }
      return response.data.data;
    } catch (err) {
      throw new Error(extractApiErrorMessage(err, 'Failed to load policy details'));
    }
  }

  async createPolicy(data: CreatePolicyRequest): Promise<PolicySummary> {
    try {
      const response = await this.client.post<ApiResponse<PolicySummary>>('/policies', data);
      if (!response.data.success) {
        throw new Error(response.data.error.message);
      }
      return response.data.data;
    } catch (err) {
      throw new Error(extractApiErrorMessage(err, 'Failed to create policy'));
    }
  }

  async updatePolicy(id: string, data: UpdatePolicyRequest): Promise<PolicySummary> {
    try {
      const response = await this.client.patch<ApiResponse<PolicySummary>>(`/policies/${id}`, data);
      if (!response.data.success) {
        throw new Error(response.data.error.message);
      }
      return response.data.data;
    } catch (err) {
      throw new Error(extractApiErrorMessage(err, 'Failed to update policy'));
    }
  }

  async archivePolicy(id: string, data: ArchivePolicyRequest): Promise<PolicySummary> {
    try {
      const response = await this.client.post<ApiResponse<PolicySummary>>(`/policies/${id}/archive`, data);
      if (!response.data.success) {
        throw new Error(response.data.error.message);
      }
      return response.data.data;
    } catch (err) {
      throw new Error(extractApiErrorMessage(err, 'Failed to archive policy'));
    }
  }

  async listPolicyVersions(policyId: string): Promise<PolicyVersionDetail[]> {
    try {
      const response = await this.client.get<ApiResponse<PolicyVersionDetail[]>>(
        `/policies/${policyId}/versions`,
      );
      if (!response.data.success) {
        throw new Error(response.data.error.message);
      }
      return response.data.data;
    } catch (err) {
      throw new Error(extractApiErrorMessage(err, 'Failed to load policy versions'));
    }
  }

  async createPolicyVersion(
    policyId: string,
    data: CreatePolicyVersionRequest,
  ): Promise<PolicyVersionDetail> {
    try {
      const response = await this.client.post<ApiResponse<PolicyVersionDetail>>(
        `/policies/${policyId}/versions`,
        data,
      );
      if (!response.data.success) {
        throw new Error(response.data.error.message);
      }
      return response.data.data;
    } catch (err) {
      throw new Error(extractApiErrorMessage(err, 'Failed to create policy version'));
    }
  }

  async getPolicyVersion(versionId: string): Promise<PolicyVersionDetail> {
    try {
      const response = await this.client.get<ApiResponse<PolicyVersionDetail>>(
        `/policy-versions/${versionId}`,
      );
      if (!response.data.success) {
        throw new Error(response.data.error.message);
      }
      return response.data.data;
    } catch (err) {
      throw new Error(extractApiErrorMessage(err, 'Failed to load policy version'));
    }
  }

  async updatePolicyVersion(
    versionId: string,
    data: UpdatePolicyVersionRequest,
  ): Promise<PolicyVersionDetail> {
    try {
      const response = await this.client.patch<ApiResponse<PolicyVersionDetail>>(
        `/policy-versions/${versionId}`,
        data,
      );
      if (!response.data.success) {
        throw new Error(response.data.error.message);
      }
      return response.data.data;
    } catch (err) {
      throw new Error(extractApiErrorMessage(err, 'Failed to update policy version'));
    }
  }

  async submitVersionForReview(
    versionId: string,
    data: SubmitReviewRequest,
  ): Promise<PolicyVersionDetail> {
    try {
      const response = await this.client.post<ApiResponse<PolicyVersionDetail>>(
        `/policy-versions/${versionId}/submit-review`,
        data,
      );
      if (!response.data.success) {
        throw new Error(response.data.error.message);
      }
      return response.data.data;
    } catch (err) {
      throw new Error(extractApiErrorMessage(err, 'Failed to submit version for review'));
    }
  }

  async submitReviewDecision(
    versionId: string,
    data: SubmitReviewDecisionRequest,
  ): Promise<PolicyVersionDetail> {
    try {
      const response = await this.client.post<ApiResponse<PolicyVersionDetail>>(
        `/policy-versions/${versionId}/reviews`,
        data,
      );
      if (!response.data.success) {
        throw new Error(response.data.error.message);
      }
      return response.data.data;
    } catch (err) {
      throw new Error(extractApiErrorMessage(err, 'Failed to submit review decision'));
    }
  }

  async submitApprovalDecision(
    versionId: string,
    data: SubmitApprovalDecisionRequest,
  ): Promise<PolicyVersionDetail> {
    try {
      const response = await this.client.post<ApiResponse<PolicyVersionDetail>>(
        `/policy-versions/${versionId}/approvals`,
        data,
      );
      if (!response.data.success) {
        throw new Error(response.data.error.message);
      }
      return response.data.data;
    } catch (err) {
      throw new Error(extractApiErrorMessage(err, 'Failed to submit approval decision'));
    }
  }

  isAuthenticated(): boolean {
    return !!this.accessToken;
  }

  // For testing or manual token restoration
  setAccessTokenForTesting(token: string): void {
    this.setAccessToken(token);
  }
}

export const api = new ApiClient();
