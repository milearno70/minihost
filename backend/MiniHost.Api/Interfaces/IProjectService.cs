using MiniHost.Api.DTOs;

namespace MiniHost.Api.Interfaces;

public interface IProjectService
{
    Task<IReadOnlyList<ProjectResponse>> GetAllAsync(
        Guid ownerId,
        int page,
        int pageSize,
        string? search,
        CancellationToken cancellationToken);

    Task<ProjectResponse?> GetByIdAsync(Guid ownerId, Guid projectId, CancellationToken cancellationToken);

    Task<ProjectCreationResult> CreateAsync(
        Guid ownerId,
        CreateProjectRequest request,
        CancellationToken cancellationToken);

    Task<ProjectResponse?> UpdateAsync(
        Guid ownerId,
        Guid projectId,
        UpdateProjectRequest request,
        CancellationToken cancellationToken);

    Task<bool> DeleteAsync(Guid ownerId, Guid projectId, CancellationToken cancellationToken);
}

public sealed record ProjectCreationResult(ProjectResponse? Project, ProjectCreationFailure Failure);

public enum ProjectCreationFailure
{
    None,
    InvalidSubdomain,
    Conflict
}
