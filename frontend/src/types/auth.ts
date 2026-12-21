export type UserRole = 'FAN' | 'ADMIN';

export interface User {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  createdAt: string;
  updatedAt: string;
}

export interface AuthResponse {
  user: User;
  token: string;
}

export interface HealthResponse {
  status: string;
}

export interface AdminVerifyResponse {
  authorized: boolean;
  userId: string;
  role: UserRole;
}
