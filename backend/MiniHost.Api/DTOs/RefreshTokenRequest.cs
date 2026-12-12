using System.ComponentModel.DataAnnotations;

namespace MiniHost.Api.DTOs;

/// <summary>Optional body token for non-browser refresh and logout clients.</summary>
public sealed record RefreshTokenRequest
{
    /// <summary>Refresh token; browser clients normally use the HttpOnly cookie instead.</summary>
    [StringLength(128, MinimumLength = 43)]
    [RegularExpression("^[A-Za-z0-9_-]+$")]
    public string? RefreshToken { get; init; }
}
