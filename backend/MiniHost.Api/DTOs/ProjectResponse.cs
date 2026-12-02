namespace MiniHost.Api.DTOs;

/// <summary>Project details returned by the API.</summary>
public sealed record ProjectResponse(
    Guid Id,
    string Name,
    string? Description,
    string SourceType,
    string? RepositoryUrl,
    string? DetectedRuntime,
    string Subdomain,
    string Status,
    DateTimeOffset CreatedAt,
    DateTimeOffset UpdatedAt);
