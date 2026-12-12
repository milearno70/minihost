namespace MiniHost.Api.Configuration;

public sealed class FrontendOriginOptions(IEnumerable<string> allowedOrigins)
{
    private readonly HashSet<string> allowedOriginSet =
        new(allowedOrigins, StringComparer.OrdinalIgnoreCase);

    public IReadOnlyCollection<string> AllowedOrigins => allowedOriginSet;

    public bool IsAllowed(string? origin) =>
        origin is not null && allowedOriginSet.Contains(origin);
}
