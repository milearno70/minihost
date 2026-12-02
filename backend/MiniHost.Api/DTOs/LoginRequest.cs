using System.ComponentModel.DataAnnotations;

namespace MiniHost.Api.DTOs;

/// <summary>Payload for authenticating a user.</summary>
public sealed record LoginRequest
{
    [Required, EmailAddress, MaxLength(320)]
    public required string Email { get; init; }

    [Required]
    public required string Password { get; init; }
}
