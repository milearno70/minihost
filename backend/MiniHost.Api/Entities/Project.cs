namespace MiniHost.Api.Entities;

public sealed class Project
{
    public Guid Id { get; set; }
    public Guid OwnerId { get; set; }
    public required string Name { get; set; }
    public string? Description { get; set; }
    public ProjectSourceType SourceType { get; set; }
    public string? RepositoryUrl { get; set; }
    public string? DetectedRuntime { get; set; }
    public required string Subdomain { get; set; }
    public required string Status { get; set; }
    public DateTime CreatedAt { get; set; }
    public DateTime UpdatedAt { get; set; }

    public ApplicationUser Owner { get; set; } = null!;
    public ICollection<Deployment> Deployments { get; set; } = new List<Deployment>();
}
