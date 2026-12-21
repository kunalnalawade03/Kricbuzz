import { apiRequest } from './api';
import type {
  AdminVerifyResponse,
  AuthResponse,
  HealthResponse,
  User,
} from '../types/auth';

export function checkHealth(): Promise<HealthResponse> {
  return apiRequest<HealthResponse>('/health');
}

export function signup(payload: {
  name: string;
  email: string;
  password: string;
}): Promise<AuthResponse> {
  return apiRequest<AuthResponse>('/auth/signup', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function login(payload: {
  email: string;
  password: string;
}): Promise<AuthResponse> {
  return apiRequest<AuthResponse>('/auth/login', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function fetchCurrentUser(): Promise<{ user: User }> {
  return apiRequest<{ user: User }>('/auth/me');
}

export function verifyAdminAccess(): Promise<AdminVerifyResponse> {
  return apiRequest<AdminVerifyResponse>('/auth/admin/verify');
}
