## Verilənlər bazası
Users: Id, Email (unique), PasswordHash, DisplayName, CreatedAt
Projects: Id, OwnerId (FK), Name, Description, SourceType (Zip/GitHub), RepositoryUrl, DetectedRuntime, Subdomain (unique), Status, CreatedAt, UpdatedAt
Deployments: Id, ProjectId (FK), Version, Status (Pending/Validating/Deploying/Successful/Failed), ErrorSummary, LogText, IsCurrent, StartedAt, FinishedAt

## API
POST /api/auth/register, POST /api/auth/login, GET /api/auth/me
GET/POST /api/projects, GET/PUT/DELETE /api/projects/{id}
POST /api/projects/{id}/deployments/zip
GET /api/projects/{id}/deployments, GET /api/deployments/{id}
POST /api/deployments/{id}/rollback
GET /api/dashboard/stats, GET /api/health
