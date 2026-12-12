using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using MiniHost.Api.Data;
using MiniHost.Api.Entities;

namespace MiniHost.Api.Tests;

public sealed class ApplicationDataRelationshipTests
{
    [Fact]
    public async Task UserProjectAndDeploymentKeepTheirGuidRelationships()
    {
        await using var connection = new SqliteConnection("Data Source=:memory:");
        await connection.OpenAsync();
        await using var provider = IdentityTestServices.Create(connection);
        using var scope = provider.CreateScope();
        var dbContext = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
        await dbContext.Database.EnsureCreatedAsync();

        var userId = Guid.NewGuid();
        var projectId = Guid.NewGuid();
        var deploymentId = Guid.NewGuid();
        var user = new ApplicationUser
        {
            Id = userId,
            UserName = "owner@example.test",
            NormalizedUserName = "OWNER@EXAMPLE.TEST",
            Email = "owner@example.test",
            NormalizedEmail = "OWNER@EXAMPLE.TEST",
            SecurityStamp = Guid.NewGuid().ToString(),
            FullName = "Project Owner",
            CreatedAtUtc = DateTime.UtcNow,
            IsActive = true
        };
        var project = new Project
        {
            Id = projectId,
            OwnerId = userId,
            Name = "Portfolio",
            Subdomain = "portfolio",
            Status = "Draft",
            CreatedAt = DateTime.UtcNow,
            UpdatedAt = DateTime.UtcNow
        };
        var deployment = new Deployment
        {
            Id = deploymentId,
            ProjectId = projectId,
            Version = 1,
            Status = DeploymentStatus.Pending,
            StartedAt = DateTime.UtcNow
        };

        dbContext.Users.Add(user);
        dbContext.Projects.Add(project);
        dbContext.Deployments.Add(deployment);
        await dbContext.SaveChangesAsync();
        dbContext.ChangeTracker.Clear();

        var storedProject = await dbContext.Projects.SingleAsync(item => item.Id == projectId);
        var storedDeployment = await dbContext.Deployments
            .SingleAsync(item => item.Id == deploymentId);

        Assert.Equal(userId, storedProject.OwnerId);
        Assert.Equal(projectId, storedDeployment.ProjectId);
        Assert.Equal(userId, await dbContext.Users
            .Where(item => item.Id == storedProject.OwnerId)
            .Select(item => item.Id)
            .SingleAsync());
    }
}
