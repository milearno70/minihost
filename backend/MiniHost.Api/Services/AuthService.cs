using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.WebUtilities;
using Microsoft.EntityFrameworkCore;
using Microsoft.IdentityModel.Tokens;
using MiniHost.Api.Data;
using MiniHost.Api.DTOs;
using MiniHost.Api.Entities;
using MiniHost.Api.Interfaces;

namespace MiniHost.Api.Services;

public sealed class AuthService(
    UserManager<ApplicationUser> userManager,
    ApplicationDbContext dbContext,
    JwtOptions jwtOptions) : IAuthService
{
    private static readonly TimeSpan RefreshTokenLifetime = TimeSpan.FromDays(30);

    public async Task<RegistrationOutcome> RegisterAsync(
        RegisterRequest request,
        CancellationToken cancellationToken)
    {
        var email = NormalizeEmail(request.Email);
        if (await userManager.FindByEmailAsync(email) is not null)
        {
            return new RegistrationOutcome(null, ["DuplicateEmail"]);
        }

        var user = new ApplicationUser
        {
            Id = Guid.NewGuid(),
            UserName = email,
            Email = email,
            FullName = request.DisplayName.Trim(),
            CreatedAtUtc = DateTime.UtcNow,
            IsActive = true
        };

        await using var transaction = await dbContext.Database
            .BeginTransactionAsync(cancellationToken);
        var result = await userManager.CreateAsync(user, request.Password);
        if (!result.Succeeded)
        {
            await transaction.RollbackAsync(cancellationToken);
            return new RegistrationOutcome(
                null,
                result.Errors.Select(error => error.Code).Distinct(StringComparer.Ordinal).ToArray());
        }

        var now = DateTimeOffset.UtcNow;
        var refreshToken = CreateRefreshToken(user.Id, Guid.NewGuid(), now);
        dbContext.RefreshTokens.Add(refreshToken.Entity);
        await dbContext.SaveChangesAsync(cancellationToken);
        var response = CreateAuthResponse(
            user,
            refreshToken.RawToken,
            AsDateTimeOffset(refreshToken.Entity.ExpiresAtUtc),
            now);
        await transaction.CommitAsync(cancellationToken);

        return new RegistrationOutcome(response, Array.Empty<string>());
    }

    public async Task<AuthResponse?> LoginAsync(
        LoginRequest request,
        CancellationToken cancellationToken)
    {
        var email = NormalizeEmail(request.Email);
        var user = await userManager.FindByEmailAsync(email);

        if (user is null || !user.IsActive)
        {
            return null;
        }

        await using var transaction = await dbContext.Database
            .BeginTransactionAsync(cancellationToken);
        if (!await userManager.CheckPasswordAsync(user, request.Password))
        {
            await transaction.RollbackAsync(cancellationToken);
            return null;
        }

        var now = DateTimeOffset.UtcNow;
        var refreshToken = CreateRefreshToken(user.Id, Guid.NewGuid(), now);
        dbContext.RefreshTokens.Add(refreshToken.Entity);
        await dbContext.SaveChangesAsync(cancellationToken);
        var response = CreateAuthResponse(
            user,
            refreshToken.RawToken,
            AsDateTimeOffset(refreshToken.Entity.ExpiresAtUtc),
            now);
        await transaction.CommitAsync(cancellationToken);

        return response;
    }

    public async Task<AuthResponse?> RefreshAsync(
        string refreshToken,
        CancellationToken cancellationToken)
    {
        var tokenHash = HashRefreshToken(refreshToken);
        await using var transaction = await dbContext.Database
            .BeginTransactionAsync(cancellationToken);
        var storedToken = await dbContext.RefreshTokens
            .AsNoTracking()
            .SingleOrDefaultAsync(token => token.TokenHash == tokenHash, cancellationToken);
        if (storedToken is null || !HashesMatch(storedToken.TokenHash, tokenHash))
        {
            await transaction.RollbackAsync(cancellationToken);
            return null;
        }

        var now = DateTimeOffset.UtcNow;
        if (storedToken.RevokedAtUtc is not null)
        {
            await RevokeFamilyAsync(storedToken.FamilyId, now, cancellationToken);
            await transaction.CommitAsync(cancellationToken);
            return null;
        }

        if (storedToken.ExpiresAtUtc <= now.UtcDateTime)
        {
            await RevokeTokenAsync(storedToken.Id, now, cancellationToken);
            await transaction.CommitAsync(cancellationToken);
            return null;
        }

        var user = await userManager.FindByIdAsync(storedToken.UserId.ToString());
        if (user is null || !user.IsActive)
        {
            await RevokeFamilyAsync(storedToken.FamilyId, now, cancellationToken);
            await transaction.CommitAsync(cancellationToken);
            return null;
        }

        var replacement = CreateRefreshToken(user.Id, storedToken.FamilyId, now);
        var revoked = await dbContext.RefreshTokens
            .Where(token =>
                token.Id == storedToken.Id
                && token.RevokedAtUtc == null
                && token.ExpiresAtUtc > now.UtcDateTime)
            .ExecuteUpdateAsync(
                setters => setters
                    .SetProperty(token => token.RevokedAtUtc, now.UtcDateTime)
                    .SetProperty(token => token.ReplacedByTokenHash, replacement.Entity.TokenHash),
                cancellationToken);

        if (revoked != 1)
        {
            await RevokeFamilyAsync(storedToken.FamilyId, now, cancellationToken);
            await transaction.CommitAsync(cancellationToken);
            return null;
        }

        dbContext.RefreshTokens.Add(replacement.Entity);
        await dbContext.SaveChangesAsync(cancellationToken);
        var response = CreateAuthResponse(
            user,
            replacement.RawToken,
            AsDateTimeOffset(replacement.Entity.ExpiresAtUtc),
            now);
        await transaction.CommitAsync(cancellationToken);

        return response;
    }

    public async Task LogoutAsync(string refreshToken, CancellationToken cancellationToken)
    {
        var tokenHash = HashRefreshToken(refreshToken);
        var now = DateTimeOffset.UtcNow;
        await dbContext.RefreshTokens
            .Where(token => token.TokenHash == tokenHash && token.RevokedAtUtc == null)
            .ExecuteUpdateAsync(
                setters => setters.SetProperty(token => token.RevokedAtUtc, now.UtcDateTime),
                cancellationToken);
    }

    public async Task<CurrentUserResponse?> GetCurrentUserAsync(
        Guid userId,
        CancellationToken cancellationToken)
    {
        var user = await userManager.FindByIdAsync(userId.ToString());
        if (user is null || !user.IsActive)
        {
            return null;
        }

        return new CurrentUserResponse(
            user.Id,
            user.Email!,
            user.FullName,
            new DateTimeOffset(DateTime.SpecifyKind(user.CreatedAtUtc, DateTimeKind.Utc)));
    }

    private AuthResponse CreateAuthResponse(
        ApplicationUser user,
        string refreshToken,
        DateTimeOffset refreshTokenExpiresAt,
        DateTimeOffset now)
    {
        var expiresAt = now.AddMinutes(jwtOptions.ExpiresMinutes);
        var claims = new[]
        {
            new Claim(ClaimTypes.NameIdentifier, user.Id.ToString()),
            new Claim(ClaimTypes.Email, user.Email!),
            new Claim(ClaimTypes.Name, user.FullName),
            new Claim(JwtRegisteredClaimNames.Jti, Guid.NewGuid().ToString("N"))
        };
        var signingKey = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(jwtOptions.Key));
        var credentials = new SigningCredentials(signingKey, SecurityAlgorithms.HmacSha256);
        var token = new JwtSecurityToken(
            jwtOptions.Issuer,
            jwtOptions.Audience,
            claims,
            now.UtcDateTime,
            expiresAt.UtcDateTime,
            credentials);

        return new AuthResponse(
            new JwtSecurityTokenHandler().WriteToken(token),
            "Bearer",
            expiresAt,
            user.Id,
            user.Email!,
            user.FullName)
        {
            RefreshToken = refreshToken,
            RefreshTokenExpiresAt = refreshTokenExpiresAt
        };
    }

    private static (RefreshToken Entity, string RawToken) CreateRefreshToken(
        Guid userId,
        Guid familyId,
        DateTimeOffset now)
    {
        var randomBytes = RandomNumberGenerator.GetBytes(64);
        string rawToken;
        try
        {
            rawToken = WebEncoders.Base64UrlEncode(randomBytes);
        }
        finally
        {
            CryptographicOperations.ZeroMemory(randomBytes);
        }

        var expiresAt = now.Add(RefreshTokenLifetime);
        return (
            new RefreshToken
            {
                Id = Guid.NewGuid(),
                UserId = userId,
                FamilyId = familyId,
                TokenHash = HashRefreshToken(rawToken),
                CreatedAtUtc = now.UtcDateTime,
                ExpiresAtUtc = expiresAt.UtcDateTime
            },
            rawToken);
    }

    private static string HashRefreshToken(string refreshToken)
    {
        var tokenBytes = Encoding.UTF8.GetBytes(refreshToken);
        try
        {
            return Convert.ToHexString(SHA256.HashData(tokenBytes));
        }
        finally
        {
            CryptographicOperations.ZeroMemory(tokenBytes);
        }
    }

    private static bool HashesMatch(string storedHash, string suppliedHash)
    {
        var storedBytes = Encoding.ASCII.GetBytes(storedHash);
        var suppliedBytes = Encoding.ASCII.GetBytes(suppliedHash);
        return storedBytes.Length == suppliedBytes.Length
            && CryptographicOperations.FixedTimeEquals(storedBytes, suppliedBytes);
    }

    private Task<int> RevokeTokenAsync(
        Guid tokenId,
        DateTimeOffset revokedAtUtc,
        CancellationToken cancellationToken) =>
        dbContext.RefreshTokens
            .Where(token => token.Id == tokenId && token.RevokedAtUtc == null)
            .ExecuteUpdateAsync(
                setters => setters.SetProperty(token => token.RevokedAtUtc, revokedAtUtc.UtcDateTime),
                cancellationToken);

    private Task<int> RevokeFamilyAsync(
        Guid familyId,
        DateTimeOffset revokedAtUtc,
        CancellationToken cancellationToken) =>
        dbContext.RefreshTokens
            .Where(token => token.FamilyId == familyId && token.RevokedAtUtc == null)
            .ExecuteUpdateAsync(
                setters => setters.SetProperty(token => token.RevokedAtUtc, revokedAtUtc.UtcDateTime),
                cancellationToken);

    private static DateTimeOffset AsDateTimeOffset(DateTime utcDateTime) =>
        new(DateTime.SpecifyKind(utcDateTime, DateTimeKind.Utc));

    private static string NormalizeEmail(string email) => email.Trim().ToLowerInvariant();
}
