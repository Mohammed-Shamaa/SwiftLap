using System.Text;
using System.Threading.RateLimiting;
using Microsoft.AspNetCore.RateLimiting;

var builder = WebApplication.CreateBuilder(args);
builder.WebHost.ConfigureKestrel(options => options.Limits.MaxRequestBodySize = 16_384);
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
    if (!string.Equals(context.Request.GetTypedHeaders().ContentType?.MediaType.Value, "text/plain",
        StringComparison.OrdinalIgnoreCase))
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

    return await worker.ParseAsync(source, context.RequestAborted);
}).RequireRateLimiting("parser");

app.Run();
