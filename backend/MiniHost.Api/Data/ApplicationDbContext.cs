using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Identity.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore;
using MiniHost.Api.Entities;

namespace MiniHost.Api.Data;

public sealed class ApplicationDbContext(DbContextOptions<ApplicationDbContext> options)
    : IdentityDbContext<ApplicationUser, IdentityRole<Guid>, Guid>(options)
{
    public DbSet<Project> Projects => Set<Project>();
    public DbSet<Deployment> Deployments => Set<Deployment>();
    public DbSet<RefreshToken> RefreshTokens => Set<RefreshToken>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        base.OnModelCreating(modelBuilder);

        modelBuilder.Entity<ApplicationUser>(entity =>
        {
            entity.Property(user => user.UserName).HasMaxLength(320);
            entity.Property(user => user.NormalizedUserName).HasMaxLength(320);
            entity.Property(user => user.Email).HasMaxLength(320);
            entity.Property(user => user.NormalizedEmail).HasMaxLength(320);
            entity.Property(user => user.FullName)
                .IsRequired()
                .HasMaxLength(200);
            entity.Property(user => user.CreatedAtUtc).IsRequired();
            entity.Property(user => user.IsActive).IsRequired();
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

        modelBuilder.Entity<RefreshToken>(entity =>
        {
            entity.HasKey(token => token.Id);
            entity.Property(token => token.TokenHash)
                .IsRequired()
                .HasMaxLength(64);
            entity.Property(token => token.ReplacedByTokenHash)
                .HasMaxLength(64);
            entity.HasIndex(token => token.TokenHash)
                .IsUnique();
            entity.HasIndex(token => token.FamilyId);
            entity.HasIndex(token => token.UserId);
            entity.HasOne(token => token.User)
                .WithMany()
                .HasForeignKey(token => token.UserId)
                .OnDelete(DeleteBehavior.Cascade);
        });
    }
}
