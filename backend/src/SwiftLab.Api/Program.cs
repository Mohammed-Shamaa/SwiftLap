using System.Security.Cryptography;
using System.Text;
using System.Threading.RateLimiting;
using Microsoft.AspNetCore.RateLimiting;

var builder = WebApplication.CreateBuilder(args);
var previewToken = builder.Configuration["SwiftLab:PreviewToken"];
var expectedAuthorization = string.IsNullOrWhiteSpace(previewToken)
    ? null
    : SHA256.HashData(Encoding.UTF8.GetBytes($"Bearer {previewToken}"));
if (expectedAuthorization is null && builder.Configuration.GetValue<bool>("SwiftLab:RequirePreviewToken"))
{
    throw new InvalidOperationException("SwiftLab:PreviewToken is required.");
}

builder.WebHost.ConfigureKestrel(options => options.Limits.MaxRequestBodySize = 524_288);
builder.Services.AddSingleton<PreviewWorker>();
builder.Services.AddRateLimiter(options =>
{
    options.RejectionStatusCode = StatusCodes.Status503ServiceUnavailable;
    options.AddConcurrencyLimiter("parser", limiter =>
    {
        limiter.PermitLimit = 2;
        limiter.QueueLimit = 4;
        limiter.QueueProcessingOrder = QueueProcessingOrder.OldestFirst;
    });
});

var app = builder.Build();
app.UseRateLimiter();
app.MapGet("/health", () => Results.Ok(new { status = "ok" }));
app.MapPost("/api/v1/preview/parse", async (HttpContext context, PreviewWorker worker) =>
{
    var authorization = context.Request.Headers.Authorization;
    if (expectedAuthorization is not null &&
        (authorization.Count != 1 || !CryptographicOperations.FixedTimeEquals(
            expectedAuthorization, SHA256.HashData(Encoding.UTF8.GetBytes(authorization.ToString())))))
    {
        context.Response.Headers.WWWAuthenticate = "Bearer";
        return Results.Unauthorized();
    }

    var contentType = context.Request.GetTypedHeaders().ContentType?.MediaType.Value;
    var json = string.Equals(contentType, "application/json", StringComparison.OrdinalIgnoreCase);
    if (!json && !string.Equals(contentType, "text/plain", StringComparison.OrdinalIgnoreCase))
    {
        return Results.StatusCode(StatusCodes.Status415UnsupportedMediaType);
    }

    using var reader = new StreamReader(context.Request.Body, new UTF8Encoding(false, true),
        detectEncodingFromByteOrderMarks: false);
    string source;
    try
    {
        source = await reader.ReadToEndAsync(context.RequestAborted);
    }
    catch (DecoderFallbackException)
    {
        return Results.BadRequest();
    }

    if (!json && Encoding.UTF8.GetByteCount(source) > 16_384)
    {
        return Results.StatusCode(StatusCodes.Status413PayloadTooLarge);
    }

    return await worker.ParseAsync(source, json, context.RequestAborted);
}).RequireRateLimiting("parser");

app.Run();
