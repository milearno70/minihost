using System.ComponentModel.DataAnnotations;
using MiniHost.Api.Validation;

namespace MiniHost.Api.DTOs;

/// <summary>Payload for creating a project.</summary>
public sealed record CreateProjectRequest
{
    [Required, TrimmedStringLength(3, 60)]
    public required string Name { get; init; }

    [MaxLength(500)]
    public string? Description { get; init; }

    [StringLength(30, MinimumLength = 3)]
    [RegularExpression("^[a-z0-9]+(?:-[a-z0-9]+)*$")]
    public string? Subdomain { get; init; }
}
