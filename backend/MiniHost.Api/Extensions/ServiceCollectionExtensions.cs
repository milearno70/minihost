using System.Text;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.EntityFrameworkCore;
using Microsoft.IdentityModel.Tokens;
using MiniHost.Api.Data;
using MiniHost.Api.Interfaces;
using MiniHost.Api.Services;
using Microsoft.OpenApi;

namespace MiniHost.Api.Extensions;

public static class ServiceCollectionExtensions
{
    public static IServiceCollection AddMiniHostApi(
        this IServiceCollection services,
        IConfiguration configuration)
    {
        var connectionString = configuration.GetConnectionString("Default")
            ?? throw new InvalidOperationException(
                "The ConnectionStrings__Default environment variable is required.");

        services.AddDbContext<AppDbContext>(options => options.UseNpgsql(connectionString));
        var jwtOptions = GetJwtOptions(configuration);
        var signingKey = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(jwtOptions.Key));

        services.AddSingleton(jwtOptions);
        services.AddScoped<IAuthService, AuthService>();
        services.AddScoped<IProjectService, ProjectService>();
        services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme)
            .AddJwtBearer(options =>
            {
                options.TokenValidationParameters = new TokenValidationParameters
                {
                    ValidateIssuer = true,
                    ValidIssuer = jwtOptions.Issuer,
                    ValidateAudience = true,
                    ValidAudience = jwtOptions.Audience,
                    ValidateLifetime = true,
                    ValidateIssuerSigningKey = true,
                    IssuerSigningKey = signingKey,
                    ClockSkew = TimeSpan.FromSeconds(30)
                };
            });
        services.AddAuthorization();
        services.AddControllers();
        services.AddEndpointsApiExplorer();
        services.AddSwaggerGen(options =>
        {
            options.AddSecurityDefinition("Bearer", new OpenApiSecurityScheme
            {
                Name = "Authorization",
                Type = SecuritySchemeType.Http,
                Scheme = "bearer",
                BearerFormat = "JWT",
                In = ParameterLocation.Header,
                Description = "Enter a JWT bearer token."
            });
            options.AddSecurityRequirement(document => new OpenApiSecurityRequirement
            {
                [new OpenApiSecuritySchemeReference("Bearer", document)] = []
            });
        });

        return services;
    }

    private static JwtOptions GetJwtOptions(IConfiguration configuration)
    {
        var key = configuration["Jwt:Key"]
            ?? throw new InvalidOperationException("The Jwt__Key environment variable is required.");
        if (key.Length < 32)
        {
            throw new InvalidOperationException("The Jwt__Key environment variable must be at least 32 characters.");
        }

        var issuer = configuration["Jwt:Issuer"];
        if (string.IsNullOrWhiteSpace(issuer))
        {
            throw new InvalidOperationException("The Jwt__Issuer environment variable is required.");
        }

        var audience = configuration["Jwt:Audience"];
        if (string.IsNullOrWhiteSpace(audience))
        {
            throw new InvalidOperationException("The Jwt__Audience environment variable is required.");
        }

        var expiresMinutesValue = configuration["Jwt:ExpiresMinutes"];
        if (!int.TryParse(expiresMinutesValue, out var expiresMinutes) || expiresMinutes <= 0)
        {
            throw new InvalidOperationException(
                "The Jwt__ExpiresMinutes environment variable must be a positive integer.");
        }

        return new JwtOptions
        {
            Key = key,
            Issuer = issuer,
            Audience = audience,
            ExpiresMinutes = expiresMinutes
        };
    }
}
