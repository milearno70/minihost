using Microsoft.AspNetCore.Identity;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Options;
using MiniHost.Api.Data;
using MiniHost.Api.Entities;
using MiniHost.Api.Services;

namespace MiniHost.Api.Tests;

public sealed class LegacyBcryptPasswordHasherTests
{
    [Fact]
    public void VerifyLegacyPassword_ReturnsSuccessRehashNeeded()
    {
        var user = new ApplicationUser
        {
            Id = Guid.NewGuid(),
            FullName = "Legacy User"
        };
        var hash = BCrypt.Net.BCrypt.HashPassword("correct horse battery staple");
        var hasher = new LegacyBcryptPasswordHasher(Options.Create(new PasswordHasherOptions()));

        var result = hasher.VerifyHashedPassword(
            user, hash, "correct horse battery staple");

        Assert.Equal(PasswordVerificationResult.SuccessRehashNeeded, result);
    }

    [Fact]
    public void VerifyIdentityPassword_UsesIdentityHasher()
    {
        var user = new ApplicationUser
        {
            Id = Guid.NewGuid(),
            FullName = "Identity User"
        };
        var hasher = new LegacyBcryptPasswordHasher(Options.Create(new PasswordHasherOptions()));
        var hash = hasher.HashPassword(user, "correct horse battery staple");

        var result = hasher.VerifyHashedPassword(
            user, hash, "correct horse battery staple");

        Assert.Equal(PasswordVerificationResult.Success, result);
    }

    [Fact]
    public void VerifyWrongPassword_ReturnsFailed()
    {
        var user = new ApplicationUser
        {
            Id = Guid.NewGuid(),
            FullName = "Legacy User"
        };
        var hash = BCrypt.Net.BCrypt.HashPassword("correct horse battery staple");
        var hasher = new LegacyBcryptPasswordHasher(Options.Create(new PasswordHasherOptions()));

        var result = hasher.VerifyHashedPassword(user, hash, "incorrect password");

        Assert.Equal(PasswordVerificationResult.Failed, result);
    }

    [Fact]
    public async Task CheckPasswordAsync_RehashesLegacyPasswordAndPersistsIt()
    {
        await using var connection = new SqliteConnection("Data Source=:memory:");
        await connection.OpenAsync();
        await using var provider = IdentityTestServices.Create(connection);
        using var scope = provider.CreateScope();
        var dbContext = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
        await dbContext.Database.EnsureCreatedAsync();

        const string password = "correct horse battery staple";
        var legacyHash = BCrypt.Net.BCrypt.HashPassword(password);
        var user = new ApplicationUser
        {
            Id = Guid.NewGuid(),
            UserName = "legacy@example.test",
            NormalizedUserName = "LEGACY@EXAMPLE.TEST",
            Email = "legacy@example.test",
            NormalizedEmail = "LEGACY@EXAMPLE.TEST",
            PasswordHash = legacyHash,
            SecurityStamp = Guid.NewGuid().ToString(),
            FullName = "Legacy User",
            CreatedAtUtc = DateTime.UtcNow,
            IsActive = true
        };
        dbContext.Users.Add(user);
        await dbContext.SaveChangesAsync();

        var userManager = scope.ServiceProvider.GetRequiredService<UserManager<ApplicationUser>>();
        var verified = await userManager.CheckPasswordAsync(user, password);

        Assert.True(verified);
        Assert.NotEqual(legacyHash, user.PasswordHash);
        Assert.Equal(
            PasswordVerificationResult.Success,
            userManager.PasswordHasher.VerifyHashedPassword(user, user.PasswordHash!, password));

        await dbContext.Entry(user).ReloadAsync();
        Assert.NotEqual(legacyHash, user.PasswordHash);
    }

    [Fact]
    public async Task CheckPasswordAsync_RejectsWrongLegacyPasswordWithoutChangingHash()
    {
        await using var connection = new SqliteConnection("Data Source=:memory:");
        await connection.OpenAsync();
        await using var provider = IdentityTestServices.Create(connection);
        using var scope = provider.CreateScope();
        var dbContext = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
        await dbContext.Database.EnsureCreatedAsync();

        var legacyHash = BCrypt.Net.BCrypt.HashPassword("correct horse battery staple");
        var user = new ApplicationUser
        {
            Id = Guid.NewGuid(),
            UserName = "legacy@example.test",
            NormalizedUserName = "LEGACY@EXAMPLE.TEST",
            Email = "legacy@example.test",
            NormalizedEmail = "LEGACY@EXAMPLE.TEST",
            PasswordHash = legacyHash,
            SecurityStamp = Guid.NewGuid().ToString(),
            FullName = "Legacy User",
            CreatedAtUtc = DateTime.UtcNow,
            IsActive = true
        };
        dbContext.Users.Add(user);
        await dbContext.SaveChangesAsync();

        var userManager = scope.ServiceProvider.GetRequiredService<UserManager<ApplicationUser>>();
        var verified = await userManager.CheckPasswordAsync(user, "incorrect password");

        Assert.False(verified);
        Assert.Equal(legacyHash, user.PasswordHash);
    }
}
