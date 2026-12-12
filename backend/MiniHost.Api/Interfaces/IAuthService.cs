using MiniHost.Api.DTOs;

namespace MiniHost.Api.Interfaces;

public interface IAuthService
{
    Task<RegistrationOutcome> RegisterAsync(RegisterRequest request, CancellationToken cancellationToken);
    Task<AuthResponse?> LoginAsync(LoginRequest request, CancellationToken cancellationToken);
    Task<AuthResponse?> RefreshAsync(string refreshToken, CancellationToken cancellationToken);
    Task LogoutAsync(string refreshToken, CancellationToken cancellationToken);
    Task<CurrentUserResponse?> GetCurrentUserAsync(Guid userId, CancellationToken cancellationToken);
}

public sealed record RegistrationOutcome(
    AuthResponse? Response,
    IReadOnlyList<string> ErrorCodes);
