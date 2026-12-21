import { prisma } from '../../config/prisma';
import { AppError } from '../../utils/errors';
import { signAuthToken } from '../../utils/jwt';
import { hashPassword, verifyPassword } from '../../utils/password';
import type { UserRole } from '../../types/express';
import type { LoginInput, SignupInput } from './auth.schema';

export interface PublicUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  createdAt: Date;
  updatedAt: Date;
}

export interface AuthResult {
  user: PublicUser;
  token: string;
}

const publicUserSelect = {
  id: true,
  name: true,
  email: true,
  role: true,
  createdAt: true,
  updatedAt: true,
} as const;

export async function signupUser(input: SignupInput): Promise<AuthResult> {
  const existing = await prisma.user.findUnique({
    where: { email: input.email },
    select: { id: true },
  });

  if (existing) {
    throw new AppError(409, 'An account with this email already exists', {
      code: 'EMAIL_EXISTS',
    });
  }

  const passwordHash = await hashPassword(input.password);

  // Public signup ALWAYS assigns FAN role server-side to prevent privilege escalation.
  const user = await prisma.user.create({
    data: {
      name: input.name,
      email: input.email,
      passwordHash,
      role: 'FAN',
    },
    select: publicUserSelect,
  });

  const token = signAuthToken({
    sub: user.id,
    email: user.email,
    role: user.role,
  });

  return { user, token };
}

export async function loginUser(input: LoginInput): Promise<AuthResult> {
  const user = await prisma.user.findUnique({
    where: { email: input.email },
  });

  if (!user) {
    throw new AppError(401, 'Invalid email or password', {
      code: 'INVALID_CREDENTIALS',
    });
  }

  const isValidPassword = await verifyPassword(input.password, user.passwordHash);
  if (!isValidPassword) {
    throw new AppError(401, 'Invalid email or password', {
      code: 'INVALID_CREDENTIALS',
    });
  }

  const token = signAuthToken({
    sub: user.id,
    email: user.email,
    role: user.role,
  });

  return {
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
    },
    token,
  };
}

export async function getUserProfile(userId: string): Promise<PublicUser> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: publicUserSelect,
  });

  if (!user) {
    throw new AppError(404, 'User not found', { code: 'USER_NOT_FOUND' });
  }

  return user;
}
