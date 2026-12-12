using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.DependencyInjection.Extensions;
using MiniHost.Api.Controllers;
using MiniHost.Api.Configuration;
using MiniHost.Api.Data;
using MiniHost.Api.Entities;
using MiniHost.Api.Extensions;
using MiniHost.Api.Interfaces;
using MiniHost.Api.Services;

namespace MiniHost.Api.Tests;

internal sealed class AuthenticationApiTestHost : IAsyncDisposable
{
    private readonly SqliteConnection? sqliteConnection;
    private readonly WebApplication application;

    private AuthenticationApiTestHost(
        SqliteConnection? sqliteConnection,
        WebApplication application,
        HttpClient client,
        JwtOptions jwtOptions)
    {
        this.sqliteConnection = sqliteConnection;
        this.application = application;
        Client = client;
        JwtOptions = jwtOptions;
    }

    public HttpClient Client { get; }
    public IServiceProvider Services => application.Services;
    public JwtOptions JwtOptions { get; }

    public static async Task<AuthenticationApiTestHost> CreateAsync(
        int identityMinimumPasswordLength = 8,
        string environmentName = "Production")
    {
        return await CreateCoreAsync(
            null,
            identityMinimumPasswordLength,
            applyMigrations: false,
            environmentName: environmentName);
    }

    public static async Task<AuthenticationApiTestHost> CreatePostgreSqlAsync(
        string connectionString)
    {
        return await CreateCoreAsync(
            connectionString,
            identityMinimumPasswordLength: 8,
            applyMigrations: true,
            environmentName: Environments.Production);
    }

    private static async Task<AuthenticationApiTestHost> CreateCoreAsync(
        string? postgreSqlConnectionString,
        int identityMinimumPasswordLength,
        bool applyMigrations,
        string environmentName)
    {
        SqliteConnection? sqliteConnection = null;
        if (postgreSqlConnectionString is null)
        {
            sqliteConnection = new SqliteConnection("Data Source=:memory:");
            await sqliteConnection.OpenAsync();
        }

        var jwtOptions = new JwtOptions
        {
            Key = "authentication-test-signing-key-with-at-least-32-characters",
            Issuer = "MiniHost.Tests",
            Audience = "MiniHost.Tests.Client",
            ExpiresMinutes = 60
        };
        var builder = WebApplication.CreateBuilder(new WebApplicationOptions
        {
            EnvironmentName = environmentName
        });
        builder.WebHost.UseTestServer();
        builder.Services.AddDbContext<ApplicationDbContext>(options =>
        {
            if (postgreSqlConnectionString is null)
            {
                options.UseSqlite(sqliteConnection!);
            }
            else
            {
                options.UseNpgsql(postgreSqlConnectionString);
            }
        });
        builder.Services.AddIdentityCore<ApplicationUser>(options =>
            {
                options.Password.RequiredLength = identityMinimumPasswordLength;
                options.Password.RequireDigit = false;
                options.Password.RequireLowercase = false;
                options.Password.RequireUppercase = false;
                options.Password.RequireNonAlphanumeric = false;
                options.Password.RequiredUniqueChars = 0;
                options.User.RequireUniqueEmail = true;
            })
            .AddRoles<IdentityRole<Guid>>()
            .AddEntityFrameworkStores<ApplicationDbContext>()
            .AddSignInManager()
            .AddDefaultTokenProviders();
        builder.Services.Replace(
            ServiceDescriptor.Scoped<
                IPasswordHasher<ApplicationUser>,
                LegacyBcryptPasswordHasher>());
        builder.Services.AddSingleton(jwtOptions);
        builder.Services.AddScoped<IAuthService, AuthService>();
        builder.Services.AddScoped<IProjectService, ProjectService>();
        builder.Services.AddMiniHostBrowserCors(
            new FrontendOriginOptions(["http://localhost:5500"]));
        builder.Services.AddMiniHostJwtBearerAuthentication(jwtOptions);
        builder.Services.AddAuthorization();
        builder.Services
            .AddControllers()
            .AddApplicationPart(typeof(AuthController).Assembly);

        var application = builder.Build();
        application.UseRouting();
        application.UseCors();
        application.UseAuthentication();
        application.UseAuthorization();
        application.MapControllers();

        await using (var scope = application.Services.CreateAsyncScope())
        {
            var dbContext = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
            if (applyMigrations)
            {
                await dbContext.Database.MigrateAsync();
            }
            else
            {
                await dbContext.Database.EnsureCreatedAsync();
            }
        }

        await application.StartAsync();
        return new AuthenticationApiTestHost(
            sqliteConnection,
            application,
            application.GetTestClient(),
            jwtOptions);
    }

    public async Task<ApplicationUser> GetUserAsync(Guid userId)
    {
        await using var scope = application.Services.CreateAsyncScope();
        var dbContext = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
        return await dbContext.Users.SingleAsync(user => user.Id == userId);
    }

    public async Task SetUserActiveAsync(Guid userId, bool isActive)
    {
        await using var scope = application.Services.CreateAsyncScope();
        var dbContext = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
        var user = await dbContext.Users.SingleAsync(candidate => candidate.Id == userId);
        user.IsActive = isActive;
        await dbContext.SaveChangesAsync();
    }

    public async Task SeedUserAsync(ApplicationUser user)
    {
        await using var scope = application.Services.CreateAsyncScope();
        var dbContext = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
        dbContext.Users.Add(user);
        await dbContext.SaveChangesAsync();
    }

    public async Task SeedRefreshTokenAsync(RefreshToken refreshToken)
    {
        await using var scope = application.Services.CreateAsyncScope();
        var dbContext = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
        dbContext.RefreshTokens.Add(refreshToken);
        await dbContext.SaveChangesAsync();
    }

    public async Task<IReadOnlyList<RefreshToken>> GetRefreshTokensAsync(Guid userId)
    {
        await using var scope = application.Services.CreateAsyncScope();
        var dbContext = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
        return await dbContext.RefreshTokens
            .AsNoTracking()
            .Where(token => token.UserId == userId)
            .OrderBy(token => token.CreatedAtUtc)
            .ToListAsync();
    }

    public async ValueTask DisposeAsync()
    {
        Client.Dispose();
        await application.DisposeAsync();
        if (sqliteConnection is not null)
        {
            await sqliteConnection.DisposeAsync();
        }
    }
}
