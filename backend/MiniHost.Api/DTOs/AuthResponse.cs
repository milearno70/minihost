namespace MiniHost.Api.DTOs;

/// <summary>Bearer token and account details returned after authentication.</summary>
public sealed record AuthResponse(
    string AccessToken,
    string TokenType,
    DateTimeOffset ExpiresAt,
    Guid UserId,
    string Email,
    string DisplayName);
