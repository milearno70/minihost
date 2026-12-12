using System.Text.Json.Serialization;

namespace MiniHost.Api.DTOs;

/// <summary>Access and refresh tokens with account details returned after authentication.</summary>
public sealed record AuthResponse(
    string AccessToken,
    string TokenType,
    DateTimeOffset ExpiresAt,
    Guid UserId,
    string Email,
    string DisplayName)
{
    /// <summary>Refresh token for non-browser clients; omitted for browser-cookie responses.</summary>
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public string? RefreshToken { get; init; }

    /// <summary>UTC expiration time of the refresh token.</summary>
    public DateTimeOffset RefreshTokenExpiresAt { get; init; }
}
