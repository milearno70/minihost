namespace MiniHost.Api.DTOs;

/// <summary>Public profile details for the authenticated user.</summary>
public sealed record CurrentUserResponse(
    Guid Id,
    string Email,
    string DisplayName,
    DateTimeOffset CreatedAt);
