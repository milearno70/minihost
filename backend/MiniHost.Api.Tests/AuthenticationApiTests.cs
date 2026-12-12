using System.IdentityModel.Tokens.Jwt;
using System.Globalization;
using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.AspNetCore.WebUtilities;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Options;
using Microsoft.IdentityModel.Tokens;
using MiniHost.Api.Data;
using MiniHost.Api.DTOs;
using MiniHost.Api.Entities;
using MiniHost.Api.Services;

namespace MiniHost.Api.Tests;

public sealed class AuthenticationApiTests
{
    private const string FrontendOrigin = "http://localhost:5500";
    private const string DisallowedOrigin = "https://untrusted.example";

    [Fact]
    public async Task RegistrationAcceptsEmailAtDatabaseLimitAndRejectsOneCharacterOver()
    {
        await using var host = await AuthenticationApiTestHost.CreateAsync();
        var emailAtLimit = CreateEmail(320);

        var success = await RegisterAsync(host, emailAtLimit);

        Assert.Equal(HttpStatusCode.Created, success.StatusCode);
        var response = await success.Content.ReadFromJsonAsync<AuthResponse>();
        Assert.NotNull(response);
        Assert.Equal(emailAtLimit, response.Email);

        var overLimit = await RegisterAsync(host, CreateEmail(321));

        Assert.Equal(HttpStatusCode.BadRequest, overLimit.StatusCode);
        var validation = await overLimit.Content.ReadFromJsonAsync<ValidationProblemDetails>();
        Assert.NotNull(validation);
        Assert.Contains("Email", validation.Errors.Keys);
    }

    [Fact]
    public async Task DuplicateEmailReturnsConflictAndIdentityValidationFailureReturnsBadRequest()
    {
        await using (var host = await AuthenticationApiTestHost.CreateAsync())
        {
            var registration = await RegisterAsync(host, "duplicate@example.test");
            Assert.Equal(HttpStatusCode.Created, registration.StatusCode);

            var duplicate = await RegisterAsync(host, "DUPLICATE@example.test");

            Assert.Equal(HttpStatusCode.Conflict, duplicate.StatusCode);
            var problem = await duplicate.Content.ReadFromJsonAsync<ProblemDetails>();
            Assert.NotNull(problem);
            Assert.Equal("Email already registered.", problem.Title);
        }

        await using (var host = await AuthenticationApiTestHost.CreateAsync(identityMinimumPasswordLength: 12))
        {
            var invalidPassword = await RegisterAsync(
                host,
                "password-policy@example.test",
                password: "abcdefgh");

            Assert.Equal(HttpStatusCode.BadRequest, invalidPassword.StatusCode);
            var validation = await invalidPassword.Content.ReadFromJsonAsync<ValidationProblemDetails>();
            Assert.NotNull(validation);
            Assert.Contains("Password", validation.Errors.Keys);
            Assert.DoesNotContain("Email already registered", validation.Title);
        }
    }

    [Fact]
    public async Task InvalidRegistrationDataReturnsValidationErrorsWithoutCreatingAnAccount()
    {
        await using var host = await AuthenticationApiTestHost.CreateAsync();
        var response = await host.Client.PostAsJsonAsync(
            "/api/auth/register",
            new RegisterRequest
            {
                Email = "not-an-email",
                Password = "short",
                DisplayName = ""
            });

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        var validation = await response.Content.ReadFromJsonAsync<ValidationProblemDetails>();
        Assert.NotNull(validation);
        Assert.Contains("Email", validation.Errors.Keys);
        Assert.Contains("Password", validation.Errors.Keys);
        Assert.Contains("DisplayName", validation.Errors.Keys);
        Assert.Empty(await GetUsersAsync(host));
    }

    [Fact]
    public async Task LoginSucceedsForValidPasswordAndRejectsIncorrectPassword()
    {
        await using var host = await AuthenticationApiTestHost.CreateAsync();
        var registration = await RegisterAsync(host, "login@example.test");
        Assert.Equal(HttpStatusCode.Created, registration.StatusCode);

        var successfulLogin = await LoginAsync(host, "login@example.test", "long-password");
        Assert.Equal(HttpStatusCode.OK, successfulLogin.StatusCode);
        var response = await successfulLogin.Content.ReadFromJsonAsync<AuthResponse>();
        Assert.NotNull(response);
        Assert.False(string.IsNullOrWhiteSpace(response.AccessToken));

        var incorrectPassword = await LoginAsync(host, "login@example.test", "wrong-password");
        Assert.Equal(HttpStatusCode.Unauthorized, incorrectPassword.StatusCode);
        var problem = await incorrectPassword.Content.ReadFromJsonAsync<ProblemDetails>();
        Assert.NotNull(problem);
        Assert.Equal("Invalid email or password.", problem.Title);
    }

    [Fact]
    public async Task LoginVerifiesAndUpgradesLegacyBcryptPassword()
    {
        await using var host = await AuthenticationApiTestHost.CreateAsync();
        const string password = "legacy password for login";
        var legacyHash = BCrypt.Net.BCrypt.HashPassword(password);
        var user = new ApplicationUser
        {
            Id = Guid.NewGuid(),
            UserName = "legacy-login@example.test",
            NormalizedUserName = "LEGACY-LOGIN@EXAMPLE.TEST",
            Email = "legacy-login@example.test",
            NormalizedEmail = "LEGACY-LOGIN@EXAMPLE.TEST",
            PasswordHash = legacyHash,
            SecurityStamp = Guid.NewGuid().ToString(),
            FullName = "Legacy Login",
            CreatedAtUtc = DateTime.UtcNow,
            IsActive = true
        };
        await host.SeedUserAsync(user);

        var login = await LoginAsync(host, user.Email!, password);

        Assert.Equal(HttpStatusCode.OK, login.StatusCode);
        var upgradedUser = await host.GetUserAsync(user.Id);
        Assert.NotEqual(legacyHash, upgradedUser.PasswordHash);
        var hasher = new LegacyBcryptPasswordHasher(Options.Create(new PasswordHasherOptions()));
        Assert.Equal(
            PasswordVerificationResult.Success,
            hasher.VerifyHashedPassword(upgradedUser, upgradedUser.PasswordHash!, password));
    }

    [Fact]
    public async Task InactiveUserCannotLoginOrUseAnAlreadyIssuedJwt()
    {
        await using var host = await AuthenticationApiTestHost.CreateAsync();
        var registration = await RegisterAsync(host, "inactive@example.test");
        Assert.Equal(HttpStatusCode.Created, registration.StatusCode);
        var auth = await registration.Content.ReadFromJsonAsync<AuthResponse>();
        Assert.NotNull(auth);

        await host.SetUserActiveAsync(auth.UserId, isActive: false);

        var inactiveLogin = await LoginAsync(host, "inactive@example.test", "long-password");
        Assert.Equal(HttpStatusCode.Unauthorized, inactiveLogin.StatusCode);

        host.Client.DefaultRequestHeaders.Authorization =
            new AuthenticationHeaderValue("Bearer", auth.AccessToken);
        var me = await host.Client.GetAsync("/api/auth/me");
        var projects = await host.Client.GetAsync("/api/projects");

        Assert.Equal(HttpStatusCode.Unauthorized, me.StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, projects.StatusCode);
    }

    [Fact]
    public async Task UnauthenticatedInvalidAndExpiredTokensCannotAccessProtectedEndpoints()
    {
        await using var host = await AuthenticationApiTestHost.CreateAsync();

        var unauthenticated = await host.Client.GetAsync("/api/projects");
        Assert.Equal(HttpStatusCode.Unauthorized, unauthenticated.StatusCode);

        host.Client.DefaultRequestHeaders.Authorization =
            new AuthenticationHeaderValue("Bearer", "not-a-jwt");
        var invalidToken = await host.Client.GetAsync("/api/auth/me");
        Assert.Equal(HttpStatusCode.Unauthorized, invalidToken.StatusCode);

        host.Client.DefaultRequestHeaders.Authorization =
            new AuthenticationHeaderValue("Bearer", CreateExpiredToken(host.JwtOptions));
        var expiredToken = await host.Client.GetAsync("/api/auth/me");
        Assert.Equal(HttpStatusCode.Unauthorized, expiredToken.StatusCode);
    }

    [Fact]
    public async Task UserCannotReadAnotherUsersProject()
    {
        await using var host = await AuthenticationApiTestHost.CreateAsync();
        var ownerResponse = await RegisterAsync(host, "project-owner@example.test");
        var otherUserResponse = await RegisterAsync(host, "other-user@example.test");
        var owner = await ownerResponse.Content.ReadFromJsonAsync<AuthResponse>();
        var otherUser = await otherUserResponse.Content.ReadFromJsonAsync<AuthResponse>();
        Assert.NotNull(owner);
        Assert.NotNull(otherUser);

        host.Client.DefaultRequestHeaders.Authorization =
            new AuthenticationHeaderValue("Bearer", owner.AccessToken);
        var createProject = await host.Client.PostAsJsonAsync(
            "/api/projects",
            new CreateProjectRequest
            {
                Name = "Private site",
                Subdomain = "private-site"
            });
        Assert.Equal(HttpStatusCode.Created, createProject.StatusCode);
        var project = await createProject.Content.ReadFromJsonAsync<ProjectResponse>();
        Assert.NotNull(project);

        host.Client.DefaultRequestHeaders.Authorization =
            new AuthenticationHeaderValue("Bearer", otherUser.AccessToken);
        var readProject = await host.Client.GetAsync($"/api/projects/{project.Id}");

        Assert.Equal(HttpStatusCode.NotFound, readProject.StatusCode);
    }

    [Fact]
    public async Task SuccessfulRefreshRotatesTokenAndOnlyPersistsTokenHashes()
    {
        await using var host = await AuthenticationApiTestHost.CreateAsync();
        var registration = await RegisterAsync(host, "refresh@example.test");
        var initial = await registration.Content.ReadFromJsonAsync<AuthResponse>();
        Assert.NotNull(initial);

        var initialRecords = await host.GetRefreshTokensAsync(initial.UserId);
        var initialRecord = Assert.Single(initialRecords);
        var initialHash = HashRefreshToken(initial.RefreshToken!);
        Assert.Equal(initialHash, initialRecord.TokenHash);
        Assert.Equal(64, initialRecord.TokenHash.Length);
        Assert.DoesNotContain(initial.RefreshToken, initialRecords.Select(token => token.TokenHash));
        Assert.True(initialRecord.ExpiresAtUtc > initialRecord.CreatedAtUtc);

        var response = await RefreshAsync(host, initial.RefreshToken!);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var refreshed = await response.Content.ReadFromJsonAsync<AuthResponse>();
        Assert.NotNull(refreshed);
        Assert.NotEqual(initial.AccessToken, refreshed.AccessToken);
        Assert.NotEqual(initial.RefreshToken, refreshed.RefreshToken);
        Assert.Equal(initial.UserId, refreshed.UserId);

        var rotatedRecords = await host.GetRefreshTokensAsync(initial.UserId);
        Assert.Equal(2, rotatedRecords.Count);
        Assert.Equal(initialHash, rotatedRecords[0].TokenHash);
        Assert.NotNull(rotatedRecords[0].RevokedAtUtc);
        Assert.Equal(HashRefreshToken(refreshed.RefreshToken!), rotatedRecords[0].ReplacedByTokenHash);
        Assert.Null(rotatedRecords[1].RevokedAtUtc);
        Assert.Equal(
            HashRefreshToken(refreshed.RefreshToken!),
            rotatedRecords[1].TokenHash);
        Assert.DoesNotContain(
            refreshed.RefreshToken!,
            rotatedRecords.Select(token => token.TokenHash));
    }

    [Fact]
    public async Task ReusingRotatedTokenRevokesItsEntireFamily()
    {
        await using var host = await AuthenticationApiTestHost.CreateAsync();
        var registration = await RegisterAsync(host, "reuse@example.test");
        var initial = await registration.Content.ReadFromJsonAsync<AuthResponse>();
        Assert.NotNull(initial);

        var rotation = await RefreshAsync(host, initial.RefreshToken!);
        Assert.Equal(HttpStatusCode.OK, rotation.StatusCode);
        var replacement = await rotation.Content.ReadFromJsonAsync<AuthResponse>();
        Assert.NotNull(replacement);

        var replay = await RefreshAsync(host, initial.RefreshToken!);
        var replacementAfterReplay = await RefreshAsync(host, replacement.RefreshToken!);

        Assert.Equal(HttpStatusCode.Unauthorized, replay.StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, replacementAfterReplay.StatusCode);
        Assert.All(
            await host.GetRefreshTokensAsync(initial.UserId),
            token => Assert.NotNull(token.RevokedAtUtc));
    }

    [Fact]
    public async Task ExpiredRevokedAndUnknownRefreshTokensAreRejected()
    {
        await using var host = await AuthenticationApiTestHost.CreateAsync();
        var registration = await RegisterAsync(host, "token-state@example.test");
        var auth = await registration.Content.ReadFromJsonAsync<AuthResponse>();
        Assert.NotNull(auth);

        var expiredToken = CreateOpaqueRefreshToken();
        var revokedToken = CreateOpaqueRefreshToken();
        await host.SeedRefreshTokenAsync(CreateStoredToken(
            auth.UserId,
            expiredToken,
            DateTimeOffset.UtcNow.AddMinutes(-1)));
        var revokedRecord = CreateStoredToken(
            auth.UserId,
            revokedToken,
            DateTimeOffset.UtcNow.AddDays(1));
        revokedRecord.RevokedAtUtc = DateTime.UtcNow;
        await host.SeedRefreshTokenAsync(revokedRecord);

        var expiredResponse = await RefreshAsync(host, expiredToken);
        var revokedResponse = await RefreshAsync(host, revokedToken);
        var unknownResponse = await RefreshAsync(host, CreateOpaqueRefreshToken());

        Assert.Equal(HttpStatusCode.Unauthorized, expiredResponse.StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, revokedResponse.StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, unknownResponse.StatusCode);
        var expiredProblem = await expiredResponse.Content.ReadFromJsonAsync<ProblemDetails>();
        var unknownProblem = await unknownResponse.Content.ReadFromJsonAsync<ProblemDetails>();
        Assert.NotNull(expiredProblem);
        Assert.NotNull(unknownProblem);
        Assert.Equal(expiredProblem.Title, unknownProblem.Title);
    }

    [Fact]
    public async Task MissingAndMalformedRefreshTokensReturnBadRequest()
    {
        await using var host = await AuthenticationApiTestHost.CreateAsync();

        var missing = await host.Client.PostAsJsonAsync("/api/auth/refresh", new { });
        var malformed = await host.Client.PostAsJsonAsync(
            "/api/auth/refresh",
            new RefreshTokenRequest { RefreshToken = "not a valid token" });

        Assert.Equal(HttpStatusCode.BadRequest, missing.StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, malformed.StatusCode);
    }

    [Fact]
    public async Task LogoutIsIdempotentAndDoesNotRevealUnknownTokens()
    {
        await using var host = await AuthenticationApiTestHost.CreateAsync();
        var registration = await RegisterAsync(host, "logout@example.test");
        var auth = await registration.Content.ReadFromJsonAsync<AuthResponse>();
        Assert.NotNull(auth);

        var logout = await LogoutAsync(host, auth.RefreshToken!);
        var repeatedLogout = await LogoutAsync(host, auth.RefreshToken!);
        var unknownLogout = await LogoutAsync(host, CreateOpaqueRefreshToken());

        Assert.Equal(HttpStatusCode.NoContent, logout.StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, repeatedLogout.StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, unknownLogout.StatusCode);
        var stored = Assert.Single(await host.GetRefreshTokensAsync(auth.UserId));
        Assert.NotNull(stored.RevokedAtUtc);
    }

    [Fact]
    public async Task InactiveUserCannotRefreshAndTheirFamilyIsRevoked()
    {
        await using var host = await AuthenticationApiTestHost.CreateAsync();
        var registration = await RegisterAsync(host, "inactive-refresh@example.test");
        var auth = await registration.Content.ReadFromJsonAsync<AuthResponse>();
        Assert.NotNull(auth);
        await host.SetUserActiveAsync(auth.UserId, isActive: false);

        var refresh = await RefreshAsync(host, auth.RefreshToken!);

        Assert.Equal(HttpStatusCode.Unauthorized, refresh.StatusCode);
        Assert.All(
            await host.GetRefreshTokensAsync(auth.UserId),
            token => Assert.NotNull(token.RevokedAtUtc));
    }

    [Fact]
    public async Task BrowserRegistrationAndLoginSetSecureHttpOnlyCookiesWithoutReturningTheToken()
    {
        await using var host = await AuthenticationApiTestHost.CreateAsync();
        using var request = CreateOriginRequest(HttpMethod.Post, "/api/auth/register", FrontendOrigin);
        request.Content = JsonContent.Create(new RegisterRequest
        {
            Email = "cookie-registration@example.test",
            Password = "long-password",
            DisplayName = "Cookie User"
        });

        var response = await host.Client.SendAsync(request);

        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        Assert.Equal(FrontendOrigin, response.Headers.GetValues("Access-Control-Allow-Origin").Single());
        Assert.Equal("true", response.Headers.GetValues("Access-Control-Allow-Credentials").Single());
        var auth = await response.Content.ReadFromJsonAsync<AuthResponse>();
        Assert.NotNull(auth);
        Assert.Null(auth.RefreshToken);
        var setCookie = GetSetCookie(response);
        AssertCookieAttributes(setCookie, secure: true);
        Assert.StartsWith("minihost.refresh=", setCookie, StringComparison.Ordinal);
        var cookieExpiry = ParseCookieExpiration(setCookie);
        Assert.InRange(
            Math.Abs((auth.RefreshTokenExpiresAt - cookieExpiry).TotalSeconds),
            0,
            1.1);
        Assert.DoesNotContain(
            GetCookieValue(setCookie),
            await response.Content.ReadAsStringAsync(),
            StringComparison.Ordinal);

        using var loginRequest = CreateOriginRequest(HttpMethod.Post, "/api/auth/login", FrontendOrigin);
        loginRequest.Content = JsonContent.Create(new LoginRequest
        {
            Email = "cookie-registration@example.test",
            Password = "long-password"
        });
        var login = await host.Client.SendAsync(loginRequest);

        Assert.Equal(HttpStatusCode.OK, login.StatusCode);
        var loginAuth = await login.Content.ReadFromJsonAsync<AuthResponse>();
        Assert.NotNull(loginAuth);
        Assert.Null(loginAuth.RefreshToken);
        AssertCookieAttributes(GetSetCookie(login), secure: true);
    }

    [Fact]
    public async Task BrowserRefreshRotatesCookieAndLogoutClearsIt()
    {
        await using var host = await AuthenticationApiTestHost.CreateAsync();
        using var registrationRequest =
            CreateOriginRequest(HttpMethod.Post, "/api/auth/register", FrontendOrigin);
        registrationRequest.Content = JsonContent.Create(new RegisterRequest
        {
            Email = "cookie-rotation@example.test",
            Password = "long-password",
            DisplayName = "Cookie User"
        });
        var registration = await host.Client.SendAsync(registrationRequest);
        var initialAuth = await registration.Content.ReadFromJsonAsync<AuthResponse>();
        Assert.NotNull(initialAuth);
        var initialCookie = GetCookiePair(GetSetCookie(registration));
        var initialToken = GetCookieValue(initialCookie);

        using var refreshRequest = CreateCookieRequest(
            HttpMethod.Post,
            "/api/auth/refresh",
            FrontendOrigin,
            initialCookie);
        var refresh = await host.Client.SendAsync(refreshRequest);

        Assert.Equal(HttpStatusCode.OK, refresh.StatusCode);
        var refreshedAuth = await refresh.Content.ReadFromJsonAsync<AuthResponse>();
        Assert.NotNull(refreshedAuth);
        Assert.Null(refreshedAuth.RefreshToken);
        var rotatedCookie = GetSetCookie(refresh);
        AssertCookieAttributes(rotatedCookie, secure: true);
        Assert.NotEqual(initialToken, GetCookieValue(rotatedCookie));
        var records = await host.GetRefreshTokensAsync(initialAuth.UserId);
        Assert.Equal(2, records.Count);
        Assert.NotNull(records[0].RevokedAtUtc);
        Assert.Null(records[1].RevokedAtUtc);

        using var logoutRequest = CreateCookieRequest(
            HttpMethod.Post,
            "/api/auth/logout",
            FrontendOrigin,
            GetCookiePair(rotatedCookie));
        var logout = await host.Client.SendAsync(logoutRequest);

        Assert.Equal(HttpStatusCode.NoContent, logout.StatusCode);
        var clearedCookie = GetSetCookie(logout);
        AssertCookieAttributes(clearedCookie, secure: true);
        Assert.Equal(string.Empty, GetCookieValue(GetCookiePair(clearedCookie)));
        Assert.True(ParseCookieExpiration(clearedCookie) < DateTimeOffset.UtcNow);
        Assert.All(
            await host.GetRefreshTokensAsync(initialAuth.UserId),
            token => Assert.NotNull(token.RevokedAtUtc));
    }

    [Fact]
    public async Task CookieRefreshRequiresAnAllowedOriginAndCorsPreflightIsRestricted()
    {
        await using var host = await AuthenticationApiTestHost.CreateAsync();
        using var registrationRequest =
            CreateOriginRequest(HttpMethod.Post, "/api/auth/register", FrontendOrigin);
        registrationRequest.Content = JsonContent.Create(new RegisterRequest
        {
            Email = "cookie-csrf@example.test",
            Password = "long-password",
            DisplayName = "Cookie User"
        });
        var registration = await host.Client.SendAsync(registrationRequest);
        var auth = await registration.Content.ReadFromJsonAsync<AuthResponse>();
        Assert.NotNull(auth);
        var cookie = GetCookiePair(GetSetCookie(registration));

        using var allowedPreflight = CreatePreflightRequest(FrontendOrigin);
        var allowedPreflightResponse = await host.Client.SendAsync(allowedPreflight);
        Assert.Equal(HttpStatusCode.NoContent, allowedPreflightResponse.StatusCode);
        Assert.Equal(
            FrontendOrigin,
            allowedPreflightResponse.Headers.GetValues("Access-Control-Allow-Origin").Single());
        Assert.Equal(
            "true",
            allowedPreflightResponse.Headers.GetValues("Access-Control-Allow-Credentials").Single());

        using var deniedPreflight = CreatePreflightRequest(DisallowedOrigin);
        var deniedPreflightResponse = await host.Client.SendAsync(deniedPreflight);
        Assert.False(deniedPreflightResponse.Headers.Contains("Access-Control-Allow-Origin"));

        using var deniedRefresh = CreateCookieRequest(
            HttpMethod.Post,
            "/api/auth/refresh",
            DisallowedOrigin,
            cookie);
        var deniedResponse = await host.Client.SendAsync(deniedRefresh);
        Assert.Equal(HttpStatusCode.Forbidden, deniedResponse.StatusCode);
        Assert.False(deniedResponse.Headers.Contains("Access-Control-Allow-Origin"));

        using var deniedLogout = CreateCookieRequest(
            HttpMethod.Post,
            "/api/auth/logout",
            DisallowedOrigin,
            cookie);
        var deniedLogoutResponse = await host.Client.SendAsync(deniedLogout);
        Assert.Equal(HttpStatusCode.Forbidden, deniedLogoutResponse.StatusCode);

        using var originlessRefresh = new HttpRequestMessage(HttpMethod.Post, "/api/auth/refresh");
        originlessRefresh.Headers.Add("Cookie", cookie);
        var originlessResponse = await host.Client.SendAsync(originlessRefresh);
        Assert.Equal(HttpStatusCode.Forbidden, originlessResponse.StatusCode);

        var unchangedToken = Assert.Single(await host.GetRefreshTokensAsync(auth.UserId));
        Assert.Null(unchangedToken.RevokedAtUtc);
    }

    [Fact]
    public async Task NonBrowserClientsKeepTheRefreshTokenBodyContract()
    {
        await using var host = await AuthenticationApiTestHost.CreateAsync();
        var registration = await RegisterAsync(host, "nonbrowser@example.test");
        var initial = await registration.Content.ReadFromJsonAsync<AuthResponse>();
        Assert.NotNull(initial);
        Assert.False(string.IsNullOrWhiteSpace(initial.RefreshToken));
        Assert.False(registration.Headers.Contains("Set-Cookie"));

        var refresh = await RefreshAsync(host, initial.RefreshToken!);
        Assert.Equal(HttpStatusCode.OK, refresh.StatusCode);
        var rotated = await refresh.Content.ReadFromJsonAsync<AuthResponse>();
        Assert.NotNull(rotated);
        Assert.False(string.IsNullOrWhiteSpace(rotated.RefreshToken));
        Assert.False(refresh.Headers.Contains("Set-Cookie"));

        var logout = await LogoutAsync(host, rotated.RefreshToken!);
        Assert.Equal(HttpStatusCode.NoContent, logout.StatusCode);
        Assert.False(logout.Headers.Contains("Set-Cookie"));
    }

    [Fact]
    public async Task DevelopmentHttpCookieDoesNotSetSecureAttribute()
    {
        await using var host = await AuthenticationApiTestHost.CreateAsync(
            environmentName: "Development");
        using var request = CreateOriginRequest(HttpMethod.Post, "/api/auth/register", FrontendOrigin);
        request.Content = JsonContent.Create(new RegisterRequest
        {
            Email = "development-cookie@example.test",
            Password = "long-password",
            DisplayName = "Cookie User"
        });

        var response = await host.Client.SendAsync(request);

        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        AssertCookieAttributes(GetSetCookie(response), secure: false);
    }

    internal static async Task<HttpResponseMessage> RegisterAsync(
        AuthenticationApiTestHost host,
        string email,
        string password = "long-password")
    {
        return await host.Client.PostAsJsonAsync(
            "/api/auth/register",
            new RegisterRequest
            {
                Email = email,
                Password = password,
                DisplayName = "Test User"
            });
    }

    private static Task<HttpResponseMessage> RefreshAsync(
        AuthenticationApiTestHost host,
        string refreshToken) =>
        host.Client.PostAsJsonAsync(
            "/api/auth/refresh",
            new RefreshTokenRequest { RefreshToken = refreshToken });

    private static Task<HttpResponseMessage> LogoutAsync(
        AuthenticationApiTestHost host,
        string refreshToken) =>
        host.Client.PostAsJsonAsync(
            "/api/auth/logout",
            new RefreshTokenRequest { RefreshToken = refreshToken });

    private static HttpRequestMessage CreateOriginRequest(
        HttpMethod method,
        string path,
        string origin)
    {
        var request = new HttpRequestMessage(method, path);
        request.Headers.Add("Origin", origin);
        return request;
    }

    private static HttpRequestMessage CreateCookieRequest(
        HttpMethod method,
        string path,
        string origin,
        string cookie)
    {
        var request = CreateOriginRequest(method, path, origin);
        request.Headers.Add("Cookie", cookie);
        return request;
    }

    private static HttpRequestMessage CreatePreflightRequest(string origin)
    {
        var request = CreateOriginRequest(HttpMethod.Options, "/api/auth/refresh", origin);
        request.Headers.Add("Access-Control-Request-Method", "POST");
        request.Headers.Add("Access-Control-Request-Headers", "content-type");
        return request;
    }

    private static string GetSetCookie(HttpResponseMessage response) =>
        Assert.Single(response.Headers.GetValues("Set-Cookie"));

    private static string GetCookiePair(string setCookie) =>
        setCookie.Split(';', 2, StringSplitOptions.TrimEntries)[0];

    private static string GetCookieValue(string cookiePair)
    {
        var equalsIndex = cookiePair.IndexOf('=');
        Assert.True(equalsIndex >= 0);
        return cookiePair[(equalsIndex + 1)..];
    }

    private static void AssertCookieAttributes(string setCookie, bool secure)
    {
        var attributes = setCookie
            .Split(';', StringSplitOptions.TrimEntries)
            .Select(attribute => attribute.ToLowerInvariant())
            .ToArray();
        Assert.Contains("httponly", attributes);
        Assert.Contains("path=/api/auth", attributes);
        Assert.Contains("samesite=lax", attributes);
        Assert.Equal(secure, attributes.Contains("secure", StringComparer.Ordinal));
        Assert.DoesNotContain(attributes, attribute => attribute.StartsWith("domain=", StringComparison.Ordinal));
    }

    private static DateTimeOffset ParseCookieExpiration(string setCookie)
    {
        var expiration = setCookie
            .Split(';', StringSplitOptions.TrimEntries)
            .Single(attribute => attribute.StartsWith("expires=", StringComparison.OrdinalIgnoreCase));
        return DateTimeOffset.Parse(
            expiration["expires=".Length..],
            CultureInfo.InvariantCulture);
    }

    private static async Task<HttpResponseMessage> LoginAsync(
        AuthenticationApiTestHost host,
        string email,
        string password)
    {
        return await host.Client.PostAsJsonAsync(
            "/api/auth/login",
            new LoginRequest { Email = email, Password = password });
    }

    private static async Task<List<ApplicationUser>> GetUsersAsync(AuthenticationApiTestHost host)
    {
        await using var scope = host.Services.CreateAsyncScope();
        var dbContext = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
        return await dbContext.Users.AsNoTracking().ToListAsync();
    }

    private static string CreateEmail(int totalLength)
    {
        var domain = string.Join(".", Enumerable.Repeat(new string('a', 63), 4));
        var localLength = totalLength - domain.Length - 1;
        return $"{new string('a', localLength)}@{domain}";
    }

    private static string CreateOpaqueRefreshToken() =>
        WebEncoders.Base64UrlEncode(RandomNumberGenerator.GetBytes(64));

    private static RefreshToken CreateStoredToken(
        Guid userId,
        string rawToken,
        DateTimeOffset expiresAtUtc)
    {
        var createdAtUtc = DateTime.UtcNow.AddDays(-1);
        return new RefreshToken
        {
            Id = Guid.NewGuid(),
            UserId = userId,
            FamilyId = Guid.NewGuid(),
            TokenHash = HashRefreshToken(rawToken),
            CreatedAtUtc = createdAtUtc,
            ExpiresAtUtc = expiresAtUtc.UtcDateTime
        };
    }

    private static string HashRefreshToken(string token) =>
        Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(token)));

    private static string CreateExpiredToken(JwtOptions options)
    {
        var issuedAt = DateTime.UtcNow.AddHours(-2);
        var token = new JwtSecurityToken(
            options.Issuer,
            options.Audience,
            [new Claim(ClaimTypes.NameIdentifier, Guid.NewGuid().ToString())],
            issuedAt,
            issuedAt.AddMinutes(1),
            new SigningCredentials(
                new SymmetricSecurityKey(Encoding.UTF8.GetBytes(options.Key)),
                SecurityAlgorithms.HmacSha256));
        return new JwtSecurityTokenHandler().WriteToken(token);
    }
}
