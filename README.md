# SwiftLab Studio

SwiftLab is a browser playground for a supported subset of SwiftUI. Edit `ContentView.swift`, select **Run**, and interact with your view in the phone preview. The included counter responds to the **+** and **−** buttons.

## Run on Windows

1. Start Docker Desktop with the Linux engine.
2. Run `docker compose up --build` from the repository root. The initial build compiles SwiftSyntax and can take several minutes.
3. Open [SwiftLab Studio](http://localhost:3000).
4. Change a label or the counter step and select **Run**. Each run starts from the state declared in the file. Select a row under **Problems** to jump to its position in the editor.

Docker Compose binds the web app to localhost. Use `docker compose down` to stop it. Restarting the app preserves the browser's draft for that origin. For development, the optional `database` profile starts PostgreSQL. This slice stores drafts in the browser and does not connect to PostgreSQL.

## Deploy to Render and Vercel

Deploy the API first. Render runs ASP.NET Core and the SwiftSyntax executable in one Docker web service. Vercel hosts the Next.js Studio and forwards preview requests from its server to Render. The browser uses only the Studio's origin. This release uses browser storage for drafts and requires no hosted database.

### Render

1. In the [Render Dashboard](https://dashboard.render.com), choose **New → Blueprint**, connect the [SwiftLap repository](https://github.com/Mohammed-Shamaa/SwiftLap), and select `main` with Blueprint path `render.yaml`.
2. Apply the Blueprint. It builds the API image from the repository root, listens on port `10000`, and checks `/health`. The first build compiles SwiftSyntax.
3. Copy the service's HTTPS URL. Open that URL with `/health` appended and check for `{"status":"ok"}`.
4. In the service's **Environment** settings, copy the generated `SwiftLab__PreviewToken` directly into Vercel's secret setting below.

The Blueprint uses the Free web service plan for the demo. An idle instance can take about a minute to wake. The Studio waits for the API to become healthy if Render returns a loading page. [Render Free plan behavior](https://render.com/docs/free#spinning-down-on-idle)

### Vercel

1. Import the same GitHub repository in [Vercel](https://vercel.com/new). Select **Next.js**, set **Root Directory** to `apps/web`, and choose **Node.js 24.x** to match CI. Use `main` for production. The checked-in `vercel.json` supplies the install and build commands, including the bundled Monaco assets through `npm run build`.
2. Leave **Automatically expose System Environment Variables** enabled. Add these variables to **Production** before deploying:

   | Variable | Value |
   | --- | --- |
   | `SWIFTLAB_API_URL` | The Render service's HTTPS origin, such as `https://swiftlap-api.onrender.com` |
   | `SWIFTLAB_API_TOKEN` | The Render `SwiftLab__PreviewToken`, saved as a sensitive variable |

   Set the same variables in **Preview** if branch deploys should also use this API. Redeploy the Studio after changing either value. [Vercel environment variables](https://vercel.com/docs/environment-variables)

3. Open the Vercel URL. Run the sample, press **+**, and replace a supported view with `Slider()` to verify both the interactive preview and diagnostics. The Render `/health` endpoint stays public for platform checks. Direct requests to `/api/v1/preview/parse` require the token.

## Preview language

| Feature | Supported syntax |
| --- | --- |
| File | One `struct Name: View`, optional `import SwiftUI`, and one `var body: some View` |
| Layout | `VStack` and `HStack`, with optional integer `spacing:` |
| Text | Single-line quoted strings, with optional `\(count)` interpolation in `Text` |
| Buttons | A literal title, followed by `{}`, `{ count += N }`, or `{ count -= N }` |
| State | One optional `@State private var count = 0`. The initial and rendered values are bounded to ±1,000,000 |
| Modifiers | `padding`, `cornerRadius`, `font`, `foregroundColor`, `background` |

Spacing, padding and corner radius use integer values from 0 to 400. Fonts support `.body`, `.title`, `.headline`, `.caption`, and `.largeTitle`. Colors support `.blue`, `.indigo`, `.orange`, `.red`, `.green`, `.gray`, `.white`, and `.black`. Styles are flattened onto the rendered view, so modifier order can differ from SwiftUI. The structured preview does not execute Swift, and unsupported expressions return diagnostics.

## Architecture and checks

The Next.js Studio sends text to a same-origin proxy. ASP.NET Core passes that source to a separate SwiftSyntax executable over standard input. The worker returns a versioned JSON tree or source diagnostics. The web app validates the response and renders it through allowlisted React components. The phone frame is a browser preview.

```powershell
cd apps/web
npm ci
npm run typecheck
npm run lint
npm test
npm run build
cd ../..
dotnet build backend/SwiftLab.slnx -c Release
swift test --package-path workers/swift-parser
```

Use Swift 6.2 on Linux or macOS for the last command. Account and project APIs, EF Core persistence, multi-file editing, full SwiftUI coverage, and isolated Swift CLI execution are future milestones.

With Compose running, run `npx playwright install chromium` and `npm run test:e2e` from `apps/web` to check the full editor-to-preview flow in Chromium.
