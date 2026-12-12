export interface UserRecord {
  id: string;
  email: string;
  normalizedEmail: string;
  displayName: string;
  passwordHash: string;
  createdAtUtc: string;
  isActive: boolean;
}

export interface RefreshTokenRecord {
  id: string;
  userId: string;
  familyId: string;
  tokenHash: string;
  createdAtUtc: number;
  expiresAtUtc: number;
  revokedAtUtc: number | null;
  replacedByTokenHash: string | null;
}

export interface ProjectRecord {
  id: string;
  ownerId: string;
  name: string;
  description: string | null;
  sourceType: string;
  repositoryUrl: string | null;
  detectedRuntime: string | null;
  subdomain: string;
  status: string;
  createdAt: string;
  updatedAt: string;
}

// In-memory store replacing PostgreSQL/EF Core for AI Studio runtime
export const store = {
  usersById: new Map<string, UserRecord>(),
  usersByEmail: new Map<string, UserRecord>(),
  refreshTokensByHash: new Map<string, RefreshTokenRecord>(),
  projectsById: new Map<string, ProjectRecord>()
};
