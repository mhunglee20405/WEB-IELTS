import { apiRequest } from "../client";
import type {
  AcademicPolicySettings,
  UpdateAcademicPolicyRequest,
} from "../types";

export interface SetupStatus {
  isInitialized: boolean;
  adminCount: number;
  totalUsers: number;
  requiresSetupToken?: boolean;
}

export interface BootstrapAdminPayload {
  fullName: string;
  email: string;
  password: string;
  phone?: string;
  setupToken?: string;
}

export interface BootstrapAdminResponse {
  success: boolean;
  message: string;
  user: {
    id: string;
    email: string;
    fullName: string;
    role: string;
    status: string;
  };
}

export const systemApi = {
  async getSetupStatus(): Promise<SetupStatus> {
    return apiRequest<SetupStatus>({
      method: "GET",
      path: "/system/setup-status",
      skipAuth: true,
    });
  },

  async bootstrapAdmin(payload: BootstrapAdminPayload): Promise<BootstrapAdminResponse> {
    return apiRequest<BootstrapAdminResponse>({
      method: "POST",
      path: "/system/bootstrap-admin",
      body: payload,
      headers: payload.setupToken ? { "x-setup-token": payload.setupToken } : undefined,
      skipAuth: true,
    });
  },

  async getSettings(): Promise<AcademicPolicySettings> {
    return apiRequest<AcademicPolicySettings>({
      method: "GET",
      path: "/system/settings",
    });
  },

  async updateSettings(
    payload: UpdateAcademicPolicyRequest,
  ): Promise<AcademicPolicySettings> {
    return apiRequest<AcademicPolicySettings>({
      method: "PATCH",
      path: "/system/settings",
      body: payload,
    });
  },
};
