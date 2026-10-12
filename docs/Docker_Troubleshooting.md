# Docker troubleshooting

Windows PowerShell guide for this project's Docker Desktop / WSL 2 setup. Docker start, stop, build and recovery commands are run manually by the user.

## 1. First recovery steps

For a Docker hang, crash or WSL startup error, try this sequence first:

1. Cancel a hanging Docker command with Ctrl+C. Save work in any WSL applications: the shutdown command below stops all running WSL distributions and the WSL 2 virtual machine. [Microsoft WSL commands](https://learn.microsoft.com/en-us/windows/wsl/basic-commands#shutdown)
2. Use the Docker Desktop tray menu to **Quit Docker Desktop**. Closing its window alone is insufficient.
3. In PowerShell, run:

   ```powershell
   wsl --shutdown
   ```

   After it returns, check that WSL can answer before reopening Docker:

   ```powershell
   wsl --list --verbose
   ```

   If this command hangs too, cancel it and proceed to the computer restart in step 5. This shows WSL is not responding; it does not identify the underlying cause.

4. Open Docker Desktop again and wait until it reports the engine is running. Check:

   ```powershell
   docker version
   ```

   A responsive **Server** section is an initial check, not proof that pulls or builds work. For this recurring startup failure, also inspect fresh backend log entries as described below. Persistent new `waiting for init control API` or failed-ping entries mean recovery is not established, even if `docker version` or `docker ps` returns. Log wording can vary between versions; do not require one exact success message.
5. If shutdown or the WSL list command hangs, or Docker still fails to start, save your work and **restart the computer**. Open Docker Desktop after restarting and repeat the WSL, version and fresh-log checks.

Retry the original build or application command once after recovery. If the same failure returns, collect the evidence below before another retry. These recovery steps stop running services; they do not deliberately remove application images, containers or volumes.

On 12 October 2026, the user confirmed that rebooting resolved the stall for this attempt and supplied a Docker Desktop build-details reference. This supports the reboot recovery step; it does not identify cached RAM as the cause of the earlier HCS allocation failure. Build logs and image/container verification are recorded separately in [Part 3 verification](Part3_Docker_Verification.md).

## 2. Know which resources you are troubleshooting

| Resource | Normal application | Disposable Part 3 verification |
| --- | --- | --- |
| Image | `pm-app:latest` | `pm-app-part3-manual-20261012:latest` |
| Container | `pm-app` | `pm-app-part3-manual-20261012` |
| Database volume | `pm-data` | `pm-data-part3-manual-20261012` |
| URL | `http://127.0.0.1:8080/` | `http://127.0.0.1:18084/` |
| Container port | `8000` | `8000` |

The image is the build output; the container is an instance created from an image. They may share a name, but matching names are not required. An existing container retains its original image ID even if that image tag is later rebuilt.

The SQLite board is stored in the volume mounted at `/app/data`. Preserve `pm-data`. Do not use factory reset, Clean / Purge data, volume pruning, `wsl --unregister`, or deletion of Docker's VHDX files as routine recovery: these can remove stored resources. Docker documents its reset and purge options in [Desktop troubleshooting](https://docs.docker.com/desktop/troubleshoot-and-support/troubleshoot/).

Use [Part 3 verification](Part3_Docker_Verification.md) for its build, fresh test volume, deliberate browser reset opt-in and exact cleanup commands. Ordinary E2E tests use isolated local services; never point external reset tests at the normal application.

## 3. Collect evidence if recovery fails

Record the time, full error and last build output. In PowerShell, run these separately; cancel a command if it hangs:

```powershell
wsl --version
wsl --status
wsl --list --verbose
docker version
```

Read saved Docker Desktop host logs without issuing more requests to a stalled engine:

```powershell
$dockerHostLogDirectory = Join-Path $env:LOCALAPPDATA 'Docker\log\host'
Get-ChildItem -LiteralPath $dockerHostLogDirectory -Filter 'com.docker.backend.exe.log*' |
    Sort-Object LastWriteTime -Descending |
    Select-Object -First 5 Name, LastWriteTime, Length
Get-Content -LiteralPath (Join-Path $dockerHostLogDirectory 'com.docker.backend.exe.log') -Tail 100
```

If the current log lacks the failure, inspect the rotated log covering that time. Check timestamps before attributing an old error to a new failure. Remove credentials and sensitive paths from excerpts you share; do not share `.env` or Docker credential files. Docker Desktop also offers diagnostics through **Troubleshoot**; review what you submit before uploading it.

Compare entries immediately before and after the recovery attempt. Look for a new backend startup/session and VM startup progress, and whether fresh init-control waits and ping failures continue. A steadily increasing wait duration within the same session suggests the earlier startup attempt is still waiting. Absence of a `VM started` message alone does not prove failure; combine log evidence with command responsiveness and actual progress on the retried build.

The user supplied a follow-up Claude report describing continued waits at 11:53 on 12 October and a hanging `wsl --list --verbose`, despite responsive Docker API queries. Those later observations have not been independently checked here. They justify stronger readiness checks; they do not establish that a user skipped recovery or explain how individual API responses were served.

Only after WSL responds, `docker version` returns a Server section and fresh logs no longer indicate a stalled startup, collect:

```powershell
docker context show
docker buildx ls
docker ps -a --format 'table {{.Names}}\t{{.Image}}\t{{.Status}}\t{{.Ports}}'
docker image ls
docker volume ls
```

## 4. Build hangs while booting BuildKit

Reported symptom:

```text
#1 [internal] booting buildkit
#1 pulling image moby/buildkit:buildx-stable-1
```

This is builder startup, before the project's frontend or backend build steps. A `docker-container` builder needs a separate BuildKit container. Inspect the selected driver's actual value with `docker buildx ls`; the names `default` and `desktop-linux` do not establish the driver. [Docker container driver](https://docs.docker.com/build/builders/drivers/docker-container/)

On 12 October 2026, both builders on this host were inactive `docker-container` builders. Saved logs showed WSL VM startup failing with `Wsl/Service/AttachDisk/CreateVm/HCS/0x800705aa` before image-pull requests waited for the engine. A direct BuildKit pull also hung. This established an engine startup failure for that incident; the underlying resource allocation cause remains unknown. See the dated evidence in [Part 3 verification](Part3_Docker_Verification.md#confirmed-engine-startup-failure).

Apply the first recovery steps, then retry the Part 3 build:

```powershell
Set-Location F:\AIProjects\vibe\pm
docker build --load --pull --progress=plain -t pm-app-part3-manual-20261012:latest .
```

`--load` makes the completed build available in the local image store with a `docker-container` builder; it does not fix an engine hang. [Build output options](https://docs.docker.com/reference/cli/docker/buildx/build/#load)

If the engine responds but a pull now returns a registry, DNS, proxy or authentication error, investigate that specific error. A stalled pull alone does not prove a network issue. Do not remove builders, disable BuildKit or downgrade packages to work around an unproven cause.

## 5. Container missing, stopped, unhealthy or using an old image

### Successful build shown as a PowerShell error

Windows PowerShell 5.1 can format native stderr redirected through `2>&1 | Tee-Object` as `NativeCommandError`. Docker writes ordinary build progress to that stream. Check the actual build exit code and final export status before treating an error-shaped progress record as a failed build. Prefer a maintained PowerShell 7 release. [Microsoft native-command output](https://learn.microsoft.com/en-us/powershell/scripting/learn/shell/running-commands)

For text logging across PowerShell versions, merge the native streams before the pipeline:

```powershell
cmd.exe /d /c "docker build --load --pull --progress=plain -t pm-app-part6-manual-20261012:latest .cache/part6/source 2>&1" | Tee-Object .cache/part6/evidence/docker-build.log
if ($LASTEXITCODE -ne 0) { throw "Docker build failed" }
```

The Part 6 log on 12 October completed image export, naming and unpacking despite that progress record. A harmless fixture reproduced the Windows PowerShell 5.1 formatting with exit 0; the revised merge retained both streams without error wrapping and preserved a deliberate exit 7. Do not rerun a completed build just to remove this presentation issue.

Its separate Git provenance warning was traced to the copied verification repository's sandbox ownership. No application build step failed; its source hashes remain recorded in the verification manifest. Avoid a blanket global safe.directory exception. Cached install steps do not supply fresh dependency-install evidence.

### Container checks

Once the engine is responsive, inspect the normal application:

```powershell
docker container inspect pm-app --format '{{.State.Status}} {{.Config.Image}} {{.Image}}'
docker image inspect pm-app:latest --format '{{.Id}}'
docker logs --tail 100 pm-app
docker port pm-app
```

- **No such container:** an image may still exist. Building an image does not create a container. Use the project's start script to build and create the normal application when you intend to deploy it.
- **Stopped container:** if you want to resume that existing version, run `docker start pm-app` manually, then check health.
- **Old application after rebuilding:** compare the container's image ID with the tag's current image ID. Restarting an existing container does not update it. The start script recreates the normal container using the built image and reuses `pm-data`.
- **Container exits or health fails:** use its current logs to identify the backend startup failure before rebuilding or replacing resources.
- **Port unavailable:** inspect the port owner before changing or stopping a service. The normal host binding should be `127.0.0.1:8080`; the verification binding is `127.0.0.1:18084`.

For an intentional normal deployment, from the repository root:

```powershell
Set-Location F:\AIProjects\vibe\pm
.\scripts\start.ps1
Invoke-RestMethod http://127.0.0.1:8080/api/health
```

The start script rebuilds the image and replaces `pm-app`. It loads the root `.env` and preserves the named database volume. A healthy response is `status: ok`; it confirms API readiness, not completion of browser tests. For test-container problems, substitute only the exact disposable names and URL from the verification guide.

## 6. Resource errors and maintenance

For `HCS/0x800705aa` / insufficient system resources, retain the logs and record Windows Task Manager's **Available** RAM and **Committed** usage/limit at the failure time. Cached RAM alone does not prove exhaustion; Windows can reclaim standby memory. [Windows memory accounting](https://learn.microsoft.com/en-us/windows/win32/memory/memory-performance-information)

The 12 October memory snapshot, taken after a responsive `docker version` result, showed about 35 GiB available RAM and commit usage of 42.2/70.2 GiB. The saved `.wslconfig` specified an 8 GB memory cap, 4 GB swap and gradual memory reclamation. These readings do not establish conditions during the earlier failure, prove the running VM applied those limits or demonstrate complete Docker recovery. Avoid cache purges or arbitrary memory/pagefile changes without evidence.

If the allocation error returns after shutdown and reboot, inspect Windows events around the failure time. In Event Viewer, check **Windows Logs > System** and available **Applications and Services Logs > Microsoft > Windows > Hyper-V-Compute** channels. Hyper-V-Compute records Host Compute Service (HCS) events; channel availability varies. [Microsoft Hyper-V event logs](https://techcommunity.microsoft.com/blog/virtualization/looking-at-the-hyper-v-event-log-january-2018-edition/382411)

For example, this read-only PowerShell query collects System warnings/errors within ten minutes of the recorded local failure time. Replace the example date/time for a new incident:

```powershell
$dockerFailureTime = Get-Date -Year 2026 -Month 10 -Day 12 -Hour 10 -Minute 54 -Second 45
Get-WinEvent -FilterHashtable @{
    LogName = 'System'
    StartTime = $dockerFailureTime.AddMinutes(-10)
    EndTime = $dockerFailureTime.AddMinutes(10)
    Level = 1, 2, 3
} | Select-Object TimeCreated, ProviderName, Id, LevelDisplayName, Message
```

Also discover available HCS channels before choosing one to inspect:

```powershell
Get-WinEvent -ListLog '*Hyper-V-Compute*' |
    Select-Object LogName, IsEnabled, RecordCount
```

If access is denied, use an elevated PowerShell window for these read-only queries. No matching events or a missing/disabled channel does not rule out an allocation failure. Correlate timestamps and messages with Docker's logs before changing settings. [Get-WinEvent filters](https://learn.microsoft.com/en-us/powershell/scripting/samples/creating-get-winevent-queries-with-filterhashtable)

If failures recur after recovery, check supported updates for Docker Desktop, Windows and WSL. Record versions before and after; update maintained software rather than weakening checks or using obsolete builds. The WSL update command is:

```powershell
wsl --update
```

Run maintenance manually when you can tolerate an interruption. Follow any requested restart, then verify the Server section, container health and the relevant application tests again. [Microsoft WSL update commands](https://learn.microsoft.com/en-us/windows/wsl/basic-commands#update-wsl)
