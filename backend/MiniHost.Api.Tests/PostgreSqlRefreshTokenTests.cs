using System.Net;
using System.Net.Http.Json;
using Microsoft.AspNetCore.TestHost;
using MiniHost.Api.DTOs;
using Npgsql;

namespace MiniHost.Api.Tests;

public sealed class PostgreSqlRefreshTokenTests
{
    [PostgreSqlFact]
    public async Task ConcurrentRefreshRequestsCanRotateOneTokenOnlyOnce()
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

        var schemaName = $"minihost_refresh_test_{Guid.NewGuid():N}";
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
            await using var host = await AuthenticationApiTestHost.CreatePostgreSqlAsync(
                schemaConnection.ConnectionString);
            var registration = await AuthenticationApiTests.RegisterAsync(
                host,
                "concurrent-refresh@example.test");
            Assert.Equal(HttpStatusCode.Created, registration.StatusCode);
            var auth = await registration.Content.ReadFromJsonAsync<AuthResponse>();
            Assert.NotNull(auth);

            using var firstRequest = CreateRefreshRequest(auth.RefreshToken!);
            using var secondRequest = CreateRefreshRequest(auth.RefreshToken!);
            var firstRefresh = host.Client.SendAsync(firstRequest);
            var secondRefresh = host.Client.SendAsync(secondRequest);
            var results = await Task.WhenAll(firstRefresh, secondRefresh);

            Assert.Single(results, response => response.StatusCode == HttpStatusCode.OK);
            Assert.Single(results, response => response.StatusCode == HttpStatusCode.Unauthorized);
            var storedTokens = await host.GetRefreshTokensAsync(auth.UserId);
            Assert.Equal(2, storedTokens.Count);
            Assert.All(storedTokens, token => Assert.NotNull(token.RevokedAtUtc));
            Assert.DoesNotContain(auth.RefreshToken, storedTokens.Select(token => token.TokenHash));
        }
        finally
        {
            await using var dropSchema = new NpgsqlCommand(
                $"DROP SCHEMA \"{schemaName}\" CASCADE;",
                adminConnection);
            await dropSchema.ExecuteNonQueryAsync();
        }
    }

    private static HttpRequestMessage CreateRefreshRequest(string token) =>
        new(HttpMethod.Post, "/api/auth/refresh")
        {
            Content = JsonContent.Create(new RefreshTokenRequest { RefreshToken = token })
        };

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
