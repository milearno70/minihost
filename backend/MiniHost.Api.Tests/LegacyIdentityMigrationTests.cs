using Microsoft.EntityFrameworkCore.Migrations;
using Microsoft.EntityFrameworkCore.Migrations.Operations;
using MiniHost.Api.Data.Migrations;

namespace MiniHost.Api.Tests;

public sealed class LegacyIdentityMigrationTests
{
    [Fact]
    public void UpRenamesUsersAndNeverRecreatesExistingProjectOrDeploymentTables()
    {
        var builder = new MigrationBuilder("Npgsql.EntityFrameworkCore.PostgreSQL");
        new ExposedMigration().ApplyUp(builder);

        Assert.Contains(
            builder.Operations.OfType<RenameTableOperation>(),
            operation => operation.Name == "Users" && operation.NewName == "AspNetUsers");
        Assert.DoesNotContain(
            builder.Operations.OfType<DropTableOperation>(),
            operation => operation.Name is "Users" or "Projects" or "Deployments");
        Assert.DoesNotContain(
            builder.Operations.OfType<CreateTableOperation>(),
            operation => operation.Name is "AspNetUsers" or "Projects" or "Deployments");
        Assert.Contains(
            builder.Operations.OfType<SqlOperation>(),
            operation => operation.Sql.Contains("duplicate_emails", StringComparison.Ordinal));
    }

    [Fact]
    public void DownKeepsApplicationDataAndRequiresLegacyCompatibleAccounts()
    {
        var builder = new MigrationBuilder("Npgsql.EntityFrameworkCore.PostgreSQL");
        new ExposedMigration().ApplyDown(builder);

        Assert.DoesNotContain(
            builder.Operations.OfType<DropTableOperation>(),
            operation => operation.Name is "Users" or "Projects" or "Deployments");
        Assert.Contains(
            builder.Operations.OfType<RenameTableOperation>(),
            operation => operation.Name == "AspNetUsers" && operation.NewName == "Users");
        Assert.Contains(
            builder.Operations.OfType<SqlOperation>(),
            operation => operation.Sql.Contains("Identity rollback stopped", StringComparison.Ordinal));
    }

    private sealed class ExposedMigration : MigrateLegacyUsersToIdentity
    {
        public void ApplyUp(MigrationBuilder builder) => Up(builder);
        public void ApplyDown(MigrationBuilder builder) => Down(builder);
    }
}
