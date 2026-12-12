using Microsoft.EntityFrameworkCore;
using MiniHost.Api.Data;
using MiniHost.Api.DTOs;
using MiniHost.Api.Entities;
using MiniHost.Api.Interfaces;
using Npgsql;

namespace MiniHost.Api.Services;

public sealed class ProjectService(ApplicationDbContext dbContext) : IProjectService
{
    private static readonly HashSet<string> ReservedSubdomains =
    [
        "www", "app", "api", "admin", "mail", "ftp", "root", "dashboard", "static", "cdn"
    ];

    public async Task<IReadOnlyList<ProjectResponse>> GetAllAsync(
        Guid ownerId,
        int page,
        int pageSize,
        string? search,
        CancellationToken cancellationToken)
    {
        var projects = dbContext.Projects
            .AsNoTracking()
            .Where(project => project.OwnerId == ownerId);

        if (!string.IsNullOrWhiteSpace(search))
        {
            var pattern = $"%{EscapeLikePattern(search.Trim())}%";
            projects = projects.Where(project => EF.Functions.ILike(project.Name, pattern, "\\"));
        }

        var matches = await projects
            .OrderByDescending(project => project.CreatedAt)
            .ThenBy(project => project.Id)
            .Skip((page - 1) * pageSize)
            .Take(pageSize)
            .ToListAsync(cancellationToken);

        return matches.Select(ToResponse).ToArray();
    }

    public async Task<ProjectResponse?> GetByIdAsync(
        Guid ownerId,
        Guid projectId,
        CancellationToken cancellationToken)
    {
        var project = await dbContext.Projects
            .AsNoTracking()
            .SingleOrDefaultAsync(
                candidate => candidate.Id == projectId && candidate.OwnerId == ownerId,
                cancellationToken);

        return project is null ? null : ToResponse(project);
    }

    public async Task<ProjectCreationResult> CreateAsync(
        Guid ownerId,
        CreateProjectRequest request,
        CancellationToken cancellationToken)
    {
        var name = request.Name.Trim();
        var requestedSubdomain = string.IsNullOrWhiteSpace(request.Subdomain)
            ? null
            : request.Subdomain.Trim();

        if (requestedSubdomain is not null && ReservedSubdomains.Contains(requestedSubdomain))
        {
            return new ProjectCreationResult(null, ProjectCreationFailure.InvalidSubdomain);
        }

        var baseSubdomain = requestedSubdomain ?? CreateSubdomain(name);
        if (requestedSubdomain is null && ReservedSubdomains.Contains(baseSubdomain))
        {
            baseSubdomain = $"{baseSubdomain}-site";
        }

        var maxAttempts = requestedSubdomain is null ? 1000 : 1;
        for (var attempt = 0; attempt < maxAttempts; attempt++)
        {
            var subdomain = requestedSubdomain ?? AddSuffix(baseSubdomain, attempt);
            if (await dbContext.Projects.AnyAsync(
                project => project.Subdomain == subdomain,
                cancellationToken))
            {
                if (requestedSubdomain is not null)
                {
                    return new ProjectCreationResult(null, ProjectCreationFailure.Conflict);
                }

                continue;
            }

            var project = new Project
            {
                Id = Guid.NewGuid(),
                OwnerId = ownerId,
                Name = name,
                Description = request.Description?.Trim(),
                SourceType = ProjectSourceType.Zip,
                Subdomain = subdomain,
                Status = "Draft",
                CreatedAt = DateTime.UtcNow,
                UpdatedAt = DateTime.UtcNow
            };

            dbContext.Projects.Add(project);
            try
            {
                await dbContext.SaveChangesAsync(cancellationToken);
                return new ProjectCreationResult(ToResponse(project), ProjectCreationFailure.None);
            }
            catch (DbUpdateException exception) when (IsSubdomainUniqueViolation(exception))
            {
                dbContext.Entry(project).State = EntityState.Detached;
                if (requestedSubdomain is not null)
                {
                    return new ProjectCreationResult(null, ProjectCreationFailure.Conflict);
                }
            }
        }

        return new ProjectCreationResult(null, ProjectCreationFailure.Conflict);
    }

    public async Task<ProjectResponse?> UpdateAsync(
        Guid ownerId,
        Guid projectId,
        UpdateProjectRequest request,
        CancellationToken cancellationToken)
    {
        var project = await dbContext.Projects
            .SingleOrDefaultAsync(
                candidate => candidate.Id == projectId && candidate.OwnerId == ownerId,
                cancellationToken);
        if (project is null)
        {
            return null;
        }

        project.Name = request.Name.Trim();
        project.Description = request.Description?.Trim();
        project.UpdatedAt = DateTime.UtcNow;
        await dbContext.SaveChangesAsync(cancellationToken);

        return ToResponse(project);
    }

    public async Task<bool> DeleteAsync(
        Guid ownerId,
        Guid projectId,
        CancellationToken cancellationToken)
    {
        var project = await dbContext.Projects
            .SingleOrDefaultAsync(
                candidate => candidate.Id == projectId && candidate.OwnerId == ownerId,
                cancellationToken);
        if (project is null)
        {
            return false;
        }

        dbContext.Projects.Remove(project);
        await dbContext.SaveChangesAsync(cancellationToken);
        return true;
    }

    private static string CreateSubdomain(string name)
    {
        var slug = new System.Text.StringBuilder();
        var previousWasSeparator = true;

        foreach (var character in name.ToLowerInvariant())
        {
            if (char.IsAsciiLetterOrDigit(character))
            {
                slug.Append(character);
                previousWasSeparator = false;
            }
            else if (!previousWasSeparator)
            {
                slug.Append('-');
                previousWasSeparator = true;
            }
        }

        var result = slug.ToString().Trim('-');
        if (result.Length > 30)
        {
            result = result[..30].TrimEnd('-');
        }

        return result.Length < 3 ? "project" : result;
    }

    private static string AddSuffix(string subdomain, int attempt)
    {
        if (attempt == 0)
        {
            return subdomain;
        }

        var suffix = (attempt + 1).ToString(System.Globalization.CultureInfo.InvariantCulture);
        var prefixLength = Math.Min(subdomain.Length, 30 - suffix.Length);
        return $"{subdomain[..prefixLength].TrimEnd('-')}{suffix}";
    }

    private static string EscapeLikePattern(string value) =>
        value.Replace("\\", "\\\\", StringComparison.Ordinal)
            .Replace("%", "\\%", StringComparison.Ordinal)
            .Replace("_", "\\_", StringComparison.Ordinal);

    private static bool IsSubdomainUniqueViolation(DbUpdateException exception) =>
        exception.InnerException is PostgresException
        {
            SqlState: PostgresErrorCodes.UniqueViolation,
            ConstraintName: "IX_Projects_Subdomain"
        };

    private static ProjectResponse ToResponse(Project project) =>
        new(
            project.Id,
            project.Name,
            project.Description,
            project.SourceType.ToString(),
            project.RepositoryUrl,
            project.DetectedRuntime,
            project.Subdomain,
            project.Status,
            new DateTimeOffset(DateTime.SpecifyKind(project.CreatedAt, DateTimeKind.Utc)),
            new DateTimeOffset(DateTime.SpecifyKind(project.UpdatedAt, DateTimeKind.Utc)));
}
