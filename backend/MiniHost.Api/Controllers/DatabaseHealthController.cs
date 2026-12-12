using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using MiniHost.Api.Data;
using MiniHost.Api.DTOs;
using System.Data.Common;

namespace MiniHost.Api.Controllers;

[ApiController]
[Route("api/health/database")]
public sealed class DatabaseHealthController(ApplicationDbContext dbContext) : ControllerBase
{
    [HttpGet]
    [ProducesResponseType<HealthResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType<HealthResponse>(StatusCodes.Status503ServiceUnavailable)]
    public async Task<ActionResult<HealthResponse>> Get(
        CancellationToken cancellationToken)
    {
        try
        {
            var canConnect = await dbContext.Database
                .CanConnectAsync(cancellationToken);

            return canConnect
                ? Ok(new HealthResponse("healthy"))
                : StatusCode(
                    StatusCodes.Status503ServiceUnavailable,
                    new HealthResponse("unhealthy"));
        }
        catch (DbException)
        {
            return StatusCode(
                StatusCodes.Status503ServiceUnavailable,
                new HealthResponse("unhealthy"));
        }
        catch (InvalidOperationException)
        {
            return StatusCode(
                StatusCodes.Status503ServiceUnavailable,
                new HealthResponse("unhealthy"));
        }
    }
}
