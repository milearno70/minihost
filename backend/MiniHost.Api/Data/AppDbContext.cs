using Microsoft.EntityFrameworkCore;
using MiniHost.Api.Entities;

namespace MiniHost.Api.Data;

public sealed class AppDbContext(DbContextOptions<AppDbContext> options) : DbContext(options)
{
    public DbSet<User> Users => Set<User>();
    public DbSet<Project> Projects => Set<Project>();
    public DbSet<Deployment> Deployments => Set<Deployment>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<User>(entity =>
        {
            entity.HasKey(user => user.Id);
            entity.HasIndex(user => user.Email).IsUnique();
            entity.Property(user => user.Email).IsRequired();
            entity.Property(user => user.PasswordHash).IsRequired();
            entity.Property(user => user.DisplayName).IsRequired();
        });

        modelBuilder.Entity<Project>(entity =>
        {
            entity.HasKey(project => project.Id);
            entity.HasIndex(project => project.Subdomain).IsUnique();
            entity.Property(project => project.Name).IsRequired();
            entity.Property(project => project.SourceType).HasConversion<string>();
            entity.Property(project => project.Subdomain).IsRequired();
            entity.Property(project => project.Status).IsRequired();
            entity.HasOne(project => project.Owner)
                .WithMany(user => user.Projects)
                .HasForeignKey(project => project.OwnerId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<Deployment>(entity =>
        {
            entity.HasKey(deployment => deployment.Id);
            entity.Property(deployment => deployment.Status).HasConversion<string>();
            entity.HasOne(deployment => deployment.Project)
                .WithMany(project => project.Deployments)
                .HasForeignKey(deployment => deployment.ProjectId)
                .OnDelete(DeleteBehavior.Cascade);
        });
    }
}
