namespace MiniHost.Api.Entities;

public enum DeploymentStatus
{
    Pending,
    Validating,
    Deploying,
    Successful,
    Failed
}
