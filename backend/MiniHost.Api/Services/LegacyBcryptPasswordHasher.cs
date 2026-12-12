using System.Text.RegularExpressions;
using Microsoft.AspNetCore.Identity;
using Microsoft.Extensions.Options;
using MiniHost.Api.Entities;

namespace MiniHost.Api.Services;

public sealed class LegacyBcryptPasswordHasher : IPasswordHasher<ApplicationUser>
{
    private static readonly Regex LegacyHashPattern = new(
        @"^\$2[aby]\$(0[4-9]|1[0-6])\$[./A-Za-z0-9]{53}$",
        RegexOptions.CultureInvariant | RegexOptions.Compiled);

    private readonly PasswordHasher<ApplicationUser> identityPasswordHasher;

    public LegacyBcryptPasswordHasher(IOptions<PasswordHasherOptions> options)
    {
        identityPasswordHasher = new PasswordHasher<ApplicationUser>(options);
    }

    public string HashPassword(ApplicationUser user, string password) =>
        identityPasswordHasher.HashPassword(user, password);

    public PasswordVerificationResult VerifyHashedPassword(
        ApplicationUser user,
        string hashedPassword,
        string providedPassword)
    {
        if (string.IsNullOrEmpty(hashedPassword))
        {
            return PasswordVerificationResult.Failed;
        }

        if (!LegacyHashPattern.IsMatch(hashedPassword))
        {
            return identityPasswordHasher.VerifyHashedPassword(
                user,
                hashedPassword,
                providedPassword);
        }

        try
        {
            return BCrypt.Net.BCrypt.Verify(providedPassword, hashedPassword)
                ? PasswordVerificationResult.SuccessRehashNeeded
                : PasswordVerificationResult.Failed;
        }
        catch (BCrypt.Net.SaltParseException)
        {
            return PasswordVerificationResult.Failed;
        }
    }
}
