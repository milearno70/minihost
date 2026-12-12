using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using MiniHost.Api.DTOs;

namespace MiniHost.Api.Tests;

public sealed class WebsitesApiTests
{
    [Fact]
    public async Task WebsiteCrudUsesOwnerScopedProjectStorage()
    {
        await using var host = await AuthenticationApiTestHost.CreateAsync();
        var ownerResponse = await AuthenticationApiTests.RegisterAsync(host, "website-owner@example.test");
        var otherResponse = await AuthenticationApiTests.RegisterAsync(host, "website-other@example.test");
        var owner = await ownerResponse.Content.ReadFromJsonAsync<AuthResponse>();
        var other = await otherResponse.Content.ReadFromJsonAsync<AuthResponse>();
        Assert.NotNull(owner);
        Assert.NotNull(other);

        host.Client.DefaultRequestHeaders.Authorization =
            new AuthenticationHeaderValue("Bearer", owner.AccessToken);
        var create = await host.Client.PostAsJsonAsync(
            "/api/websites",
            new CreateProjectRequest
            {
                Name = "Personal website",
                Description = "A portfolio website",
                Subdomain = "personal-site"
            });

        Assert.Equal(HttpStatusCode.Created, create.StatusCode);
        var created = await create.Content.ReadFromJsonAsync<ProjectResponse>();
        Assert.NotNull(created);
        Assert.EndsWith($"/api/websites/{created.Id}", create.Headers.Location!.ToString());
        Assert.Equal("Personal website", created.Name);
        Assert.Equal("personal-site", created.Subdomain);
        Assert.Equal("Draft", created.Status);

        var list = await host.Client.GetFromJsonAsync<List<ProjectResponse>>("/api/websites");
        Assert.NotNull(list);
        Assert.Collection(list, website => Assert.Equal(created.Id, website.Id));

        var details = await host.Client.GetFromJsonAsync<ProjectResponse>($"/api/websites/{created.Id}");
        Assert.Equal(created.Id, details!.Id);

        var update = await host.Client.PutAsJsonAsync(
            $"/api/websites/{created.Id}",
            new UpdateProjectRequest
            {
                Name = "Updated website",
                Description = "Updated portfolio"
            });
        Assert.Equal(HttpStatusCode.OK, update.StatusCode);
        var updated = await update.Content.ReadFromJsonAsync<ProjectResponse>();
        Assert.NotNull(updated);
        Assert.Equal("Updated website", updated.Name);
        Assert.Equal("Updated portfolio", updated.Description);
        Assert.Equal("personal-site", updated.Subdomain);

        host.Client.DefaultRequestHeaders.Authorization =
            new AuthenticationHeaderValue("Bearer", other.AccessToken);
        Assert.Empty(await host.Client.GetFromJsonAsync<List<ProjectResponse>>("/api/websites") ?? []);
        Assert.Equal(
            HttpStatusCode.NotFound,
            (await host.Client.GetAsync($"/api/websites/{created.Id}")).StatusCode);
        Assert.Equal(
            HttpStatusCode.NotFound,
            (await host.Client.PutAsJsonAsync(
                $"/api/websites/{created.Id}",
                new UpdateProjectRequest { Name = "Cross-user edit" })).StatusCode);
        Assert.Equal(
            HttpStatusCode.NotFound,
            (await host.Client.DeleteAsync($"/api/websites/{created.Id}")).StatusCode);

        host.Client.DefaultRequestHeaders.Authorization =
            new AuthenticationHeaderValue("Bearer", owner.AccessToken);
        Assert.Equal(
            HttpStatusCode.NoContent,
            (await host.Client.DeleteAsync($"/api/websites/{created.Id}")).StatusCode);
        Assert.Equal(
            HttpStatusCode.NotFound,
            (await host.Client.GetAsync($"/api/websites/{created.Id}")).StatusCode);
    }

    [Fact]
    public async Task WebsiteEndpointsRequireAuthenticationAndRejectInvalidInput()
    {
        await using var host = await AuthenticationApiTestHost.CreateAsync();
        var websiteId = Guid.NewGuid();

        Assert.Equal(HttpStatusCode.Unauthorized, (await host.Client.GetAsync("/api/websites")).StatusCode);
        Assert.Equal(
            HttpStatusCode.Unauthorized,
            (await host.Client.GetAsync($"/api/websites/{websiteId}")).StatusCode);
        Assert.Equal(
            HttpStatusCode.Unauthorized,
            (await host.Client.PostAsJsonAsync(
                "/api/websites",
                new CreateProjectRequest { Name = "Unauthenticated website" })).StatusCode);
        Assert.Equal(
            HttpStatusCode.Unauthorized,
            (await host.Client.PutAsJsonAsync(
                $"/api/websites/{websiteId}",
                new UpdateProjectRequest { Name = "Unauthenticated edit" })).StatusCode);
        Assert.Equal(
            HttpStatusCode.Unauthorized,
            (await host.Client.DeleteAsync($"/api/websites/{websiteId}")).StatusCode);

        var userResponse = await AuthenticationApiTests.RegisterAsync(host, "website-validation@example.test");
        var user = await userResponse.Content.ReadFromJsonAsync<AuthResponse>();
        Assert.NotNull(user);
        host.Client.DefaultRequestHeaders.Authorization =
            new AuthenticationHeaderValue("Bearer", user.AccessToken);

        var invalidName = await host.Client.PostAsJsonAsync(
            "/api/websites",
            new CreateProjectRequest { Name = "x" });
        Assert.Equal(HttpStatusCode.BadRequest, invalidName.StatusCode);

        var reservedDomain = await host.Client.PostAsJsonAsync(
            "/api/websites",
            new CreateProjectRequest
            {
                Name = "Valid website",
                Subdomain = "api"
            });
        Assert.Equal(HttpStatusCode.BadRequest, reservedDomain.StatusCode);
    }
}
