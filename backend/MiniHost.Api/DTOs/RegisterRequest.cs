using System.ComponentModel.DataAnnotations;

namespace MiniHost.Api.DTOs;

/// <summary>Payload for creating a user account.</summary>
public sealed record RegisterRequest
{
    [Required, EmailAddress, MaxLength(320)]
    public required string Email { get; init; }

    [Required, MinLength(8)]
    public required string Password { get; init; }

    [Required, MaxLength(200)]
    public required string DisplayName { get; init; }
}
