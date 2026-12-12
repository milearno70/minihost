using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Cors;
using Microsoft.AspNetCore.Mvc.ModelBinding;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Hosting;
using MiniHost.Api.Configuration;
using MiniHost.Api.DTOs;
using MiniHost.Api.Interfaces;

namespace MiniHost.Api.Controllers;

[ApiController]
[EnableCors("BrowserAuth")]
[Route("api/auth")]
public sealed class AuthController(
    IAuthService authService,
    FrontendOriginOptions frontendOrigins,
    IHostEnvironment hostEnvironment) : ControllerBase
{
    private const string RefreshTokenCookieName = "minihost.refresh";
    private const string RefreshTokenCookiePath = "/api/auth";

    [HttpPost("register")]
    [ProducesResponseType<AuthResponse>(StatusCodes.Status201Created)]
    [ProducesResponseType<ValidationProblemDetails>(StatusCodes.Status400BadRequest)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status409Conflict)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status403Forbidden)]
    public async Task<ActionResult<AuthResponse>> Register(
        RegisterRequest request,
        CancellationToken cancellationToken)
    {
        if (HasDisallowedOrigin())
        {
            return OriginRejected();
        }

        var result = await authService.RegisterAsync(request, cancellationToken);
        if (result.Response is not null)
        {
            var response = HasAllowedOrigin()
                ? UseRefreshCookie(result.Response)
                : result.Response;
            return CreatedAtAction(nameof(Me), response);
        }

        if (result.ErrorCodes.Any(code => code is "DuplicateEmail" or "DuplicateUserName"))
        {
            return Conflict(new ProblemDetails
            {
                Status = StatusCodes.Status409Conflict,
                Title = "Email already registered."
            });
        }

        var errors = result.ErrorCodes
            .Select(ToSafeRegistrationError)
            .GroupBy(error => error.Field, StringComparer.Ordinal)
            .ToDictionary(
                group => group.Key,
                group => group.Select(error => error.Message).Distinct(StringComparer.Ordinal).ToArray(),
                StringComparer.Ordinal);
        if (errors.Count == 0)
        {
            errors["Registration"] = ["Registration details could not be accepted."];
        }

        return BadRequest(new ValidationProblemDetails(errors)
        {
            Status = StatusCodes.Status400BadRequest,
            Title = "Registration data is invalid."
        });
    }

    [HttpPost("login")]
    [ProducesResponseType<AuthResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status400BadRequest)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status401Unauthorized)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status403Forbidden)]
    public async Task<ActionResult<AuthResponse>> Login(
        LoginRequest request,
        CancellationToken cancellationToken)
    {
        if (HasDisallowedOrigin())
        {
            return OriginRejected();
        }

        var response = await authService.LoginAsync(request, cancellationToken);
        if (response is null)
        {
            return Unauthorized(new ProblemDetails
            {
                Status = StatusCodes.Status401Unauthorized,
                Title = "Invalid email or password."
            });
        }

        if (HasAllowedOrigin())
        {
            response = UseRefreshCookie(response);
        }

        return Ok(response);
    }

    /// <summary>Exchanges a refresh token from a browser cookie or client request body.</summary>
    [HttpPost("refresh")]
    [ProducesResponseType<AuthResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType<ValidationProblemDetails>(StatusCodes.Status400BadRequest)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status401Unauthorized)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status403Forbidden)]
    public async Task<ActionResult<AuthResponse>> Refresh(
        [FromBody(EmptyBodyBehavior = EmptyBodyBehavior.Allow)] RefreshTokenRequest? request,
        CancellationToken cancellationToken)
    {
        var hasCookie = Request.Cookies.TryGetValue(RefreshTokenCookieName, out var cookieToken);
        var hasOrigin = Request.Headers.ContainsKey("Origin");
        if (HasDisallowedOrigin() || (hasCookie && !HasAllowedOrigin()))
        {
            return OriginRejected();
        }

        var isBrowserRequest = hasCookie || hasOrigin;
        var refreshToken = hasCookie ? cookieToken : request?.RefreshToken;
        if (string.IsNullOrWhiteSpace(refreshToken))
        {
            return BadRequest(new ProblemDetails
            {
                Status = StatusCodes.Status400BadRequest,
                Title = "A refresh token is required."
            });
        }

        var response = await authService.RefreshAsync(refreshToken, cancellationToken);
        if (response is null)
        {
            return Unauthorized(new ProblemDetails
            {
                Status = StatusCodes.Status401Unauthorized,
                Title = "Invalid or expired refresh token."
            });
        }

        if (isBrowserRequest)
        {
            response = UseRefreshCookie(response);
        }

        return Ok(response);
    }

    /// <summary>Revokes a refresh token and clears the browser cookie when present.</summary>
    [HttpPost("logout")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType<ValidationProblemDetails>(StatusCodes.Status400BadRequest)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status403Forbidden)]
    public async Task<IActionResult> Logout(
        [FromBody(EmptyBodyBehavior = EmptyBodyBehavior.Allow)] RefreshTokenRequest? request,
        CancellationToken cancellationToken)
    {
        var hasCookie = Request.Cookies.TryGetValue(RefreshTokenCookieName, out var cookieToken);
        var hasOrigin = Request.Headers.ContainsKey("Origin");
        if (HasDisallowedOrigin() || (hasCookie && !HasAllowedOrigin()))
        {
            return OriginRejected();
        }

        var refreshToken = hasCookie ? cookieToken : request?.RefreshToken;
        if (!string.IsNullOrWhiteSpace(refreshToken))
        {
            await authService.LogoutAsync(refreshToken, cancellationToken);
        }

        if (hasCookie || hasOrigin)
        {
            Response.Cookies.Delete(RefreshTokenCookieName, CreateRefreshCookieOptions());
        }

        return NoContent();
    }

    [Authorize]
    [HttpGet("me")]
    [ProducesResponseType<CurrentUserResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status401Unauthorized)]
    public async Task<ActionResult<CurrentUserResponse>> Me(CancellationToken cancellationToken)
    {
        var userIdValue = User.FindFirstValue(ClaimTypes.NameIdentifier);
        if (!Guid.TryParse(userIdValue, out var userId))
        {
            return Unauthorized();
        }

        var response = await authService.GetCurrentUserAsync(userId, cancellationToken);
        return response is null ? Unauthorized() : Ok(response);
    }

    private static (string Field, string Message) ToSafeRegistrationError(string code) =>
        code switch
        {
            "InvalidEmail" => ("Email", "Enter a valid email address."),
            "InvalidUserName" => ("Email", "Enter a valid email address."),
            "UserNameTooLong" => ("Email", "Email address exceeds the allowed length."),
            "PasswordTooShort" => ("Password", "Password does not meet the minimum length."),
            "PasswordRequiresDigit" => ("Password", "Password must include a digit."),
            "PasswordRequiresLower" => ("Password", "Password must include a lowercase letter."),
            "PasswordRequiresUpper" => ("Password", "Password must include an uppercase letter."),
            "PasswordRequiresNonAlphanumeric" => ("Password", "Password must include a non-alphanumeric character."),
            "PasswordRequiresUniqueChars" => ("Password", "Password does not contain enough unique characters."),
            _ => ("Registration", "Registration details could not be accepted.")
        };

    private bool HasDisallowedOrigin() =>
        Request.Headers.ContainsKey("Origin") && !HasAllowedOrigin();

    private bool HasAllowedOrigin() =>
        Request.Headers.TryGetValue("Origin", out var originValues)
        && originValues.Count == 1
        && frontendOrigins.IsAllowed(originValues[0]);

    private ObjectResult OriginRejected() =>
        StatusCode(StatusCodes.Status403Forbidden, new ProblemDetails
        {
            Status = StatusCodes.Status403Forbidden,
            Title = "Request origin is not allowed."
        });

    private AuthResponse UseRefreshCookie(AuthResponse response)
    {
        var refreshToken = response.RefreshToken
            ?? throw new InvalidOperationException("Authentication did not issue a refresh token.");
        Response.Cookies.Append(
            RefreshTokenCookieName,
            refreshToken,
            CreateRefreshCookieOptions(response.RefreshTokenExpiresAt));
        return response with { RefreshToken = null };
    }

    private CookieOptions CreateRefreshCookieOptions(DateTimeOffset? expiresAt = null) =>
        new()
        {
            HttpOnly = true,
            Secure = !hostEnvironment.IsDevelopment() || Request.IsHttps,
            SameSite = SameSiteMode.Lax,
            Path = RefreshTokenCookiePath,
            Expires = expiresAt
        };
}
