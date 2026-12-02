using System.ComponentModel.DataAnnotations;
using MiniHost.Api.Validation;

namespace MiniHost.Api.DTOs;

/// <summary>Payload for updating a project's editable details.</summary>
public sealed record UpdateProjectRequest
{
    [Required, TrimmedStringLength(3, 60)]
    public required string Name { get; init; }

    [MaxLength(500)]
    public string? Description { get; init; }
}
