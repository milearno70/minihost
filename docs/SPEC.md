## Verilənlər bazası
Users: Id, Email (unique), PasswordHash, DisplayName, CreatedAt
Projects: Id, OwnerId (FK), Name, Description, SourceType (Zip/GitHub), RepositoryUrl, DetectedRuntime, Subdomain (unique), Status, CreatedAt, UpdatedAt
Deployments: Id, ProjectId (FK), Version, Status (Pending/Validating/Deploying/Successful/Failed), ErrorSummary, LogText, IsCurrent, StartedAt, FinishedAt

## API
POST /api/auth/register, POST /api/auth/login, GET /api/auth/me
GET/POST /api/projects, GET/PUT/DELETE /api/projects/{id} (all authenticated)
GET /api/projects returns only current user's projects, paginated with `page` and
`pageSize`, optionally filtered by name with `search`. Non-owned projects
return 404.
POST /api/projects/{id}/deployments/zip
GET /api/projects/{id}/deployments, GET /api/deployments/{id}
POST /api/deployments/{id}/rollback
GET /api/dashboard/stats, GET /api/health

Project names are 3-60 characters and descriptions are limited to 500 characters.
Subdomains are unique, 3-30 lowercase ASCII letters, digits, or hyphen-separated
segments. A subdomain may be generated from the project name and cannot be
changed after project creation. New projects start in `Draft`; deleting one also
deletes its deployments.
