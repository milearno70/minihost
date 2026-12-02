namespace MiniHost.Api.Services;

public sealed class JwtOptions
{
    public required string Key { get; init; }
    public required string Issuer { get; init; }
    public required string Audience { get; init; }
    public required int ExpiresMinutes { get; init; }
}
