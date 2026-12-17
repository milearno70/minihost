# User content execution and isolation boundary

MiniHost currently does not compile or execute uploaded C# projects, shell scripts, Python files, or other server-side user programs. The C# module parses source files and renders a static browser preview. The hosted website route serves stored text/static assets; it is not a .NET execution service.

Do not add a compiler, shell, subprocess, Docker socket, or arbitrary runtime to the public backend container. There is no privileged execution worker in this repository.

Uploaded HTML/JavaScript is untrusted browser content. The site route currently sets a CSP sandbox without allow-same-origin, separating the hosted page's origin from the MiniHost dashboard. This is browser-side isolation, not a general-purpose server execution sandbox.

If server-side execution is added in the future, keep the public execution feature disabled until a separate worker host is provisioned with:
- A dedicated container/VM per job, never the API container.
- Non-root UID, no Docker socket, no host mounts or secrets.
- Read-only root filesystem and isolated temporary work directory.
- No network egress by default and no cloud metadata access.
- CPU, memory, PID, disk, output-size and wall-clock limits.
- Seccomp/AppArmor or stronger VM isolation, forced cleanup and audit logs.
- A threat-model review and tests proving isolation boundaries.

Current status: server-side arbitrary code execution is intentionally unavailable. The static preview must not be described as execution of the submitted C# program.
