using Microsoft.EntityFrameworkCore;
using MiniHost.Api.Data;

namespace MiniHost.Api.Extensions;

public static class ServiceCollectionExtensions
{
    public static IServiceCollection AddMiniHostDatabase(
        this IServiceCollection services,
        IConfiguration configuration)
    {
        var connectionString = configuration.GetConnectionString("Default")
            ?? throw new InvalidOperationException(
                "The ConnectionStrings__Default environment variable is required.");

        services.AddDbContext<AppDbContext>(options => options.UseNpgsql(connectionString));
        return services;
    }
}
