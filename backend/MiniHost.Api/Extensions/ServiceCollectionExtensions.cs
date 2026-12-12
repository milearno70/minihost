using System.Text;
using System.Security.Claims;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.Identity;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.EntityFrameworkCore;
using Microsoft.IdentityModel.Tokens;
using MiniHost.Api.Configuration;
using MiniHost.Api.Data;
using MiniHost.Api.Entities;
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
        var connectionString = configuration.GetConnectionString("DefaultConnection")
            ?? configuration.GetConnectionString("Default")
            ?? throw new InvalidOperationException(
                "The ConnectionStrings__DefaultConnection environment variable is required.");

        services.AddDbContext<ApplicationDbContext>(options => options.UseNpgsql(connectionString));
        services.AddIdentityCore<ApplicationUser>(options =>
            {
                options.Password.RequiredLength = 8;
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
        services.Replace(
            ServiceDescriptor.Scoped<
                IPasswordHasher<ApplicationUser>,
                LegacyBcryptPasswordHasher>());
        var jwtOptions = GetJwtOptions(configuration);
        services.AddSingleton(jwtOptions);
        services.AddScoped<IAuthService, AuthService>();
        services.AddScoped<IProjectService, ProjectService>();
        services.AddMiniHostJwtBearerAuthentication(jwtOptions);
        services.AddAuthorization();
        services.AddMiniHostBrowserCors(GetFrontendOriginOptions(configuration));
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

    public static IServiceCollection AddMiniHostBrowserCors(
        this IServiceCollection services,
        FrontendOriginOptions frontendOrigins)
    {
        var allowedOrigins = frontendOrigins.AllowedOrigins.ToArray();
        services.AddSingleton(frontendOrigins);
        services.AddCors(options =>
        {
            options.AddDefaultPolicy(policy =>
                policy.WithOrigins(allowedOrigins)
                    .AllowAnyHeader()
                    .AllowAnyMethod());
            options.AddPolicy("BrowserAuth", policy =>
                policy.WithOrigins(allowedOrigins)
                    .AllowAnyHeader()
                    .AllowAnyMethod()
                    .AllowCredentials());
        });

        return services;
    }

    public static IServiceCollection AddMiniHostJwtBearerAuthentication(
        this IServiceCollection services,
        JwtOptions jwtOptions)
    {
        var signingKey = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(jwtOptions.Key));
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
                options.Events = new JwtBearerEvents
                {
                    OnTokenValidated = async context =>
                    {
                        var userIdClaim = context.Principal?.FindFirstValue(ClaimTypes.NameIdentifier);
                        if (!Guid.TryParse(userIdClaim, out var userId))
                        {
                            context.Fail("Invalid token.");
                            return;
                        }

                        var dbContext = context.HttpContext.RequestServices
                            .GetRequiredService<ApplicationDbContext>();
                        var isActive = await dbContext.Users
                            .AsNoTracking()
                            .AnyAsync(
                                user => user.Id == userId && user.IsActive,
                                context.HttpContext.RequestAborted);
                        if (!isActive)
                        {
                            context.Fail("Invalid token.");
                        }
                    }
                };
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

    private static FrontendOriginOptions GetFrontendOriginOptions(IConfiguration configuration)
    {
        var configuredOrigins = configuration
            .GetSection("Cors:AllowedOrigins")
            .Get<string[]>();
        if (configuredOrigins is null || configuredOrigins.Length == 0)
        {
            throw new InvalidOperationException(
                "At least one exact frontend origin must be configured in Cors:AllowedOrigins.");
        }

        var origins = configuredOrigins
            .Select(NormalizeOrigin)
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .ToArray();
        return new FrontendOriginOptions(origins);
    }

    private static string NormalizeOrigin(string origin)
    {
        if (string.IsNullOrWhiteSpace(origin)
            || origin.Contains('*', StringComparison.Ordinal)
            || !Uri.TryCreate(origin, UriKind.Absolute, out var uri)
            || (uri.Scheme != Uri.UriSchemeHttp && uri.Scheme != Uri.UriSchemeHttps)
            || !string.IsNullOrEmpty(uri.UserInfo)
            || uri.AbsolutePath != "/"
            || !string.IsNullOrEmpty(uri.Query)
            || !string.IsNullOrEmpty(uri.Fragment))
        {
            throw new InvalidOperationException(
                "Cors:AllowedOrigins must contain exact HTTP or HTTPS origins without paths or wildcards.");
        }

        return uri.GetLeftPart(UriPartial.Authority).TrimEnd('/');
    }
}
