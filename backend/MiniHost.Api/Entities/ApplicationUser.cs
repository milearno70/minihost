using Microsoft.AspNetCore.Identity;

namespace MiniHost.Api.Entities;

public sealed class ApplicationUser : IdentityUser<Guid>
{
    public required string FullName { get; set; }
    public DateTime CreatedAtUtc { get; set; } = DateTime.UtcNow;
    public bool IsActive { get; set; } = true;

    public ICollection<Project> Projects { get; set; } = new List<Project>();
}
