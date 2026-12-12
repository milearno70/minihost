using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using MiniHost.Api.Data;
using MiniHost.Api.Entities;
using MiniHost.Api.Services;
using Npgsql;

namespace MiniHost.Api.Tests;

public sealed class PostgreSqlLegacyMigrationTests
{
    private const string InitialMigrationId = "20261202125425_InitialCreate";

    [PostgreSqlFact]
    public async Task MigrationPreservesLegacyUsersProjectsAndDeployments()
    {
        await WithIsolatedSchemaAsync(async connectionString =>
        {
            await using var dbContext = CreateDbContext(connectionString);
            await dbContext.Database.MigrateAsync(InitialMigrationId);

            var createdAt = new DateTime(2026, 12, 2, 12, 0, 0, DateTimeKind.Utc);
            var users = new[]
            {
                CreateLegacyUser("legacy.one@example.test", "Legacy Owner One", "legacy password one", createdAt),
                CreateLegacyUser("Legacy.Two@example.test", "Legacy Owner Two", "legacy password two", createdAt.AddDays(1))
            };
            var projects = new[]
            {
                new LegacyProject(Guid.NewGuid(), users[0].Id, "First site", "first-site", createdAt),
                new LegacyProject(Guid.NewGuid(), users[0].Id, "Second site", "second-site", createdAt.AddDays(1)),
                new LegacyProject(Guid.NewGuid(), users[1].Id, "Third site", "third-site", createdAt.AddDays(2))
            };
            var deployments = new[]
            {
                new LegacyDeployment(Guid.NewGuid(), projects[0].Id, 1, "Successful", createdAt),
                new LegacyDeployment(Guid.NewGuid(), projects[1].Id, 1, "Failed", createdAt.AddDays(1)),
                new LegacyDeployment(Guid.NewGuid(), projects[2].Id, 1, "Pending", createdAt.AddDays(2))
            };

            await SeedLegacyDataAsync(dbContext, users, projects, deployments);
            await dbContext.Database.MigrateAsync();

            var migratedUsers = await dbContext.Users.OrderBy(user => user.Id).ToListAsync();
            var migratedProjects = await dbContext.Projects.OrderBy(project => project.Id).ToListAsync();
            var migratedDeployments = await dbContext.Deployments
                .OrderBy(deployment => deployment.Id)
                .ToListAsync();
            var bcryptHasher = new LegacyBcryptPasswordHasher(
                Options.Create(new PasswordHasherOptions()));

            Assert.Equal(
                users.Select(user => user.Id).OrderBy(id => id),
                migratedUsers.Select(user => user.Id));
            Assert.Equal(
                projects.Select(project => project.Id).OrderBy(id => id),
                migratedProjects.Select(project => project.Id));
            Assert.Equal(
                deployments.Select(deployment => deployment.Id).OrderBy(id => id),
                migratedDeployments.Select(deployment => deployment.Id));

            foreach (var legacyUser in users)
            {
                var migratedUser = Assert.Single(
                    migratedUsers,
                    user => user.Id == legacyUser.Id);
                var normalizedEmail = legacyUser.Email.Trim().ToUpperInvariant();

                Assert.Equal(legacyUser.Email, migratedUser.Email);
                Assert.Equal(normalizedEmail, migratedUser.NormalizedEmail);
                Assert.Equal(normalizedEmail, migratedUser.NormalizedUserName);
                Assert.Equal(legacyUser.DisplayName, migratedUser.FullName);
                Assert.Equal(legacyUser.CreatedAtUtc, migratedUser.CreatedAtUtc);
                Assert.True(migratedUser.IsActive);
                Assert.False(string.IsNullOrWhiteSpace(migratedUser.SecurityStamp));
                Assert.Equal(legacyUser.PasswordHash, migratedUser.PasswordHash);
                Assert.Equal(
                    PasswordVerificationResult.SuccessRehashNeeded,
                    bcryptHasher.VerifyHashedPassword(
                        migratedUser,
                        migratedUser.PasswordHash!,
                        legacyUser.Password));
            }

            foreach (var legacyProject in projects)
            {
                var migratedProject = Assert.Single(
                    migratedProjects,
                    project => project.Id == legacyProject.Id);
                Assert.Equal(legacyProject.OwnerId, migratedProject.OwnerId);
            }

            foreach (var legacyDeployment in deployments)
            {
                var migratedDeployment = Assert.Single(
                    migratedDeployments,
                    deployment => deployment.Id == legacyDeployment.Id);
                Assert.Equal(legacyDeployment.ProjectId, migratedDeployment.ProjectId);
            }

            foreach (var tableName in new[]
                     {
                         "AspNetUsers",
                         "AspNetRoles",
                         "AspNetRoleClaims",
                         "AspNetUserClaims",
                         "AspNetUserLogins",
                         "AspNetUserRoles",
                         "AspNetUserTokens"
                     })
            {
                Assert.True(await TableExistsAsync(dbContext, tableName), tableName);
            }
        });
    }

    [PostgreSqlFact]
    public async Task MigrationRejectsInvalidEmailWithoutChangingLegacySchemaOrData()
    {
        await AssertMigrationPreflightStopsSafelyAsync(
            new[]
            {
                CreateLegacyUser("not-an-email", "Invalid Email User")
            },
            "legacy account(s) require manual review");
    }

    [PostgreSqlFact]
    public async Task MigrationRejectsDuplicateNormalizedEmailsWithoutChangingLegacySchemaOrData()
    {
        await AssertMigrationPreflightStopsSafelyAsync(
            new[]
            {
                CreateLegacyUser("duplicate@example.test", "Duplicate One"),
                CreateLegacyUser(" DUPLICATE@example.test ", "Duplicate Two")
            },
            "normalized email collision(s) require manual resolution");
    }

    private static async Task AssertMigrationPreflightStopsSafelyAsync(
        IReadOnlyCollection<LegacyUser> users,
        string expectedMessage)
    {
        await WithIsolatedSchemaAsync(async connectionString =>
        {
            await using var dbContext = CreateDbContext(connectionString);
            await dbContext.Database.MigrateAsync(InitialMigrationId);
            await SeedLegacyDataAsync(dbContext, users, Array.Empty<LegacyProject>(), Array.Empty<LegacyDeployment>());

            var exception = await Assert.ThrowsAsync<PostgresException>(
                () => dbContext.Database.MigrateAsync());

            Assert.Equal("P0001", exception.SqlState);
            Assert.Contains(expectedMessage, exception.MessageText, StringComparison.Ordinal);
            Assert.True(await TableExistsAsync(dbContext, "Users"));
            Assert.False(await TableExistsAsync(dbContext, "AspNetUsers"));
            Assert.Equal(1L, await ScalarLongAsync(
                dbContext,
                """SELECT COUNT(*) FROM "__EFMigrationsHistory";"""));
            Assert.Equal(
                InitialMigrationId,
                await ScalarStringAsync(
                    dbContext,
                    """SELECT "MigrationId" FROM "__EFMigrationsHistory";"""));
            Assert.Equal((long)users.Count, await ScalarLongAsync(
                dbContext,
                """SELECT COUNT(*) FROM "Users";"""));

            var actualUsers = await ReadLegacyUsersAsync(dbContext);
            Assert.Equal(
                users.OrderBy(user => user.Email).Select(user => (user.Email, user.PasswordHash)),
                actualUsers);
        });
    }

    private static async Task WithIsolatedSchemaAsync(
        Func<string, Task> test)
    {
        var configuredConnection = Environment.GetEnvironmentVariable("MINIHOST_TEST_CONNECTION");
        if (string.IsNullOrWhiteSpace(configuredConnection))
        {
            throw new InvalidOperationException("The PostgreSQL integration test connection is missing.");
        }

        var rootConnection = new NpgsqlConnectionStringBuilder(configuredConnection)
        {
            Pooling = false
        };
        var databaseName = rootConnection.Database;
        if (string.IsNullOrWhiteSpace(databaseName)
            || (!databaseName.EndsWith("_test", StringComparison.OrdinalIgnoreCase)
                && !databaseName.EndsWith("_tests", StringComparison.OrdinalIgnoreCase)))
        {
            throw new InvalidOperationException(
                "The PostgreSQL integration test requires a dedicated database ending in _test or _tests.");
        }

        var schemaName = $"minihost_migration_test_{Guid.NewGuid():N}";
        await using var adminConnection = new NpgsqlConnection(rootConnection.ConnectionString);
        await adminConnection.OpenAsync();
        await using (var createSchema = new NpgsqlCommand(
            $"CREATE SCHEMA \"{schemaName}\";",
            adminConnection))
        {
            await createSchema.ExecuteNonQueryAsync();
        }

        try
        {
            var schemaConnection = new NpgsqlConnectionStringBuilder(rootConnection.ConnectionString)
            {
                SearchPath = schemaName
            };
            await test(schemaConnection.ConnectionString);
        }
        finally
        {
            await using var dropSchema = new NpgsqlCommand(
                $"DROP SCHEMA \"{schemaName}\" CASCADE;",
                adminConnection);
            await dropSchema.ExecuteNonQueryAsync();
        }
    }

    private static ApplicationDbContext CreateDbContext(string connectionString)
    {
        var options = new DbContextOptionsBuilder<ApplicationDbContext>()
            .UseNpgsql(connectionString)
            .Options;
        return new ApplicationDbContext(options);
    }

    private static async Task SeedLegacyDataAsync(
        ApplicationDbContext dbContext,
        IEnumerable<LegacyUser> users,
        IEnumerable<LegacyProject> projects,
        IEnumerable<LegacyDeployment> deployments)
    {
        var connection = dbContext.Database.GetDbConnection();
        await connection.OpenAsync();

        foreach (var user in users)
        {
            await using var command = connection.CreateCommand();
            command.CommandText = """
                INSERT INTO "Users" ("Id", "Email", "PasswordHash", "DisplayName", "CreatedAt")
                VALUES (@id, @email, @passwordHash, @displayName, @createdAt);
                """;
            AddParameter(command, "id", user.Id);
            AddParameter(command, "email", user.Email);
            AddParameter(command, "passwordHash", user.PasswordHash);
            AddParameter(command, "displayName", user.DisplayName);
            AddParameter(command, "createdAt", user.CreatedAtUtc);
            await command.ExecuteNonQueryAsync();
        }

        foreach (var project in projects)
        {
            await using var command = connection.CreateCommand();
            command.CommandText = """
                INSERT INTO "Projects"
                    ("Id", "OwnerId", "Name", "Description", "SourceType", "RepositoryUrl",
                     "DetectedRuntime", "Subdomain", "Status", "CreatedAt", "UpdatedAt")
                VALUES
                    (@id, @ownerId, @name, NULL, 'Zip', NULL, NULL,
                     @subdomain, 'Draft', @createdAt, @createdAt);
                """;
            AddParameter(command, "id", project.Id);
            AddParameter(command, "ownerId", project.OwnerId);
            AddParameter(command, "name", project.Name);
            AddParameter(command, "subdomain", project.Subdomain);
            AddParameter(command, "createdAt", project.CreatedAtUtc);
            await command.ExecuteNonQueryAsync();
        }

        foreach (var deployment in deployments)
        {
            await using var command = connection.CreateCommand();
            command.CommandText = """
                INSERT INTO "Deployments"
                    ("Id", "ProjectId", "Version", "Status", "ErrorSummary", "LogText",
                     "IsCurrent", "StartedAt", "FinishedAt")
                VALUES
                    (@id, @projectId, @version, @status, NULL, NULL,
                     TRUE, @startedAt, @startedAt);
                """;
            AddParameter(command, "id", deployment.Id);
            AddParameter(command, "projectId", deployment.ProjectId);
            AddParameter(command, "version", deployment.Version);
            AddParameter(command, "status", deployment.Status);
            AddParameter(command, "startedAt", deployment.StartedAtUtc);
            await command.ExecuteNonQueryAsync();
        }

        await connection.CloseAsync();
    }

    private static void AddParameter(System.Data.IDbCommand command, string name, object value)
    {
        var parameter = command.CreateParameter();
        parameter.ParameterName = name;
        parameter.Value = value;
        command.Parameters.Add(parameter);
    }

    private static async Task<bool> TableExistsAsync(
        ApplicationDbContext dbContext,
        string tableName)
    {
        await dbContext.Database.OpenConnectionAsync();
        try
        {
            await using var command = dbContext.Database.GetDbConnection().CreateCommand();
            command.CommandText = """
                SELECT EXISTS (
                    SELECT 1
                    FROM information_schema.tables
                    WHERE table_schema = current_schema()
                      AND table_name = @tableName
                );
                """;
            AddParameter(command, "tableName", tableName);
            return (bool)(await command.ExecuteScalarAsync())!;
        }
        finally
        {
            await dbContext.Database.CloseConnectionAsync();
        }
    }

    private static async Task<long> ScalarLongAsync(ApplicationDbContext dbContext, string sql)
    {
        await dbContext.Database.OpenConnectionAsync();
        try
        {
            await using var command = dbContext.Database.GetDbConnection().CreateCommand();
            command.CommandText = sql;
            return Convert.ToInt64(await command.ExecuteScalarAsync());
        }
        finally
        {
            await dbContext.Database.CloseConnectionAsync();
        }
    }

    private static async Task<string> ScalarStringAsync(ApplicationDbContext dbContext, string sql)
    {
        await dbContext.Database.OpenConnectionAsync();
        try
        {
            await using var command = dbContext.Database.GetDbConnection().CreateCommand();
            command.CommandText = sql;
            return (string)(await command.ExecuteScalarAsync())!;
        }
        finally
        {
            await dbContext.Database.CloseConnectionAsync();
        }
    }

    private static async Task<List<(string Email, string PasswordHash)>> ReadLegacyUsersAsync(
        ApplicationDbContext dbContext)
    {
        await dbContext.Database.OpenConnectionAsync();
        try
        {
            await using var command = dbContext.Database.GetDbConnection().CreateCommand();
            command.CommandText = """SELECT "Email", "PasswordHash" FROM "Users" ORDER BY "Email";""";
            await using var reader = await command.ExecuteReaderAsync();
            var users = new List<(string Email, string PasswordHash)>();
            while (await reader.ReadAsync())
            {
                users.Add((reader.GetString(0), reader.GetString(1)));
            }

            return users;
        }
        finally
        {
            await dbContext.Database.CloseConnectionAsync();
        }
    }

    private static LegacyUser CreateLegacyUser(
        string email,
        string displayName,
        string password = "legacy test password",
        DateTime? createdAtUtc = null)
    {
        return new LegacyUser(
            Guid.NewGuid(),
            email,
            password,
            BCrypt.Net.BCrypt.HashPassword(password),
            displayName,
            createdAtUtc ?? new DateTime(2026, 12, 2, 12, 0, 0, DateTimeKind.Utc));
    }

    private sealed record LegacyUser(
        Guid Id,
        string Email,
        string Password,
        string PasswordHash,
        string DisplayName,
        DateTime CreatedAtUtc);

    private sealed record LegacyProject(
        Guid Id,
        Guid OwnerId,
        string Name,
        string Subdomain,
        DateTime CreatedAtUtc);

    private sealed record LegacyDeployment(
        Guid Id,
        Guid ProjectId,
        int Version,
        string Status,
        DateTime StartedAtUtc);

    private sealed class PostgreSqlFactAttribute : FactAttribute
    {
        public PostgreSqlFactAttribute()
        {
            if (string.IsNullOrWhiteSpace(
                    Environment.GetEnvironmentVariable("MINIHOST_TEST_CONNECTION")))
            {
                Skip = "Set MINIHOST_TEST_CONNECTION to a dedicated PostgreSQL database ending in _test or _tests.";
            }
        }
    }
}
