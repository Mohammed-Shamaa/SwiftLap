using System.ComponentModel;
using System.Diagnostics;
using System.Text;
using System.Text.Json;

internal sealed class PreviewWorker(IConfiguration configuration, ILogger<PreviewWorker> logger)
{
    public async Task<IResult> ParseAsync(string source, bool project, CancellationToken requestAborted)
    {
        var binary = configuration["SwiftLab:ParserExecutable"] ?? "SwiftLabParser";
        using var deadline = CancellationTokenSource.CreateLinkedTokenSource(requestAborted);
        deadline.CancelAfter(TimeSpan.FromSeconds(4));
        var cancellation = deadline.Token;
        var utf8 = new UTF8Encoding(false);
        using var process = new Process
        {
            StartInfo = new ProcessStartInfo(binary)
            {
                UseShellExecute = false,
                RedirectStandardInput = true,
                RedirectStandardOutput = true,
                RedirectStandardError = true,
                StandardInputEncoding = utf8,
                StandardOutputEncoding = utf8,
            },
        };
        if (project) process.StartInfo.ArgumentList.Add("--project");

        try
        {
            process.Start();
            var outputTask = process.StandardOutput.ReadToEndAsync(cancellation);
            var errorTask = process.StandardError.ReadToEndAsync(cancellation);
            await process.StandardInput.WriteAsync(source.AsMemory(), cancellation);
            process.StandardInput.Close();
            await process.WaitForExitAsync(cancellation);
            var output = await outputTask;
            await errorTask;

            if (process.ExitCode != 0)
            {
                logger.LogWarning("SwiftSyntax parser exited with status {ExitCode}", process.ExitCode);
                return Unavailable();
            }

            using var document = JsonDocument.Parse(output);
            var diagnostics = document.RootElement.GetProperty("diagnostics");
            return Results.Text(output, "application/json", Encoding.UTF8,
                diagnostics.GetArrayLength() == 0 ? StatusCodes.Status200OK : StatusCodes.Status422UnprocessableEntity);
        }
        catch (Exception error) when ((error is OperationCanceledException && !requestAborted.IsCancellationRequested)
            || error is Win32Exception or IOException or JsonException or InvalidOperationException or KeyNotFoundException)
        {
            logger.LogWarning("Preview worker failed ({FailureType})", error.GetType().Name);
            return Unavailable();
        }
        finally
        {
            try
            {
                if (!process.HasExited)
                {
                    process.Kill();
                    await process.WaitForExitAsync(CancellationToken.None);
                }
            }
            catch (InvalidOperationException) { }
            catch (Win32Exception error)
            {
                logger.LogWarning("Could not stop preview worker ({ErrorCode})", error.NativeErrorCode);
            }
        }
    }

    private static IResult Unavailable() => Results.Json(new
    {
        version = 1,
        diagnostics = new[] { new { message = "The SwiftSyntax worker is unavailable. Try again shortly.", line = 1, column = 1 } },
    }, statusCode: StatusCodes.Status503ServiceUnavailable);
}
