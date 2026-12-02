namespace MiniHost.Api.Entities;

public sealed class Deployment
{
    public Guid Id { get; set; }
    public Guid ProjectId { get; set; }
    public int Version { get; set; }
    public DeploymentStatus Status { get; set; }
    public string? ErrorSummary { get; set; }
    public string? LogText { get; set; }
    public bool IsCurrent { get; set; }
    public DateTime StartedAt { get; set; }
    public DateTime? FinishedAt { get; set; }

    public Project Project { get; set; } = null!;
}
