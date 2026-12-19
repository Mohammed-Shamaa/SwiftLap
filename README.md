# SwiftLab Studio

## Accounts and cloud projects

Set `DATABASE_URL` to the PostgreSQL connection string from the Neon **Connect** dialog. Set `BETTER_AUTH_SECRET` to a persistent random secret of at least 32 characters and `BETTER_AUTH_URL` to the public site origin. Add these server-side variables to Vercel's Production environment and redeploy. SwiftLab initializes the account and project tables when the account API first connects, so the initial database role needs permission to create tables.

For Google sign-in, create a **Web application** OAuth client in Google Cloud. Register `https://swift-lap.vercel.app/api/auth/callback/google` as an Authorized redirect URI and set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` in Vercel. Redeploy after adding those values. For local auth testing, set `BETTER_AUTH_URL=http://localhost:3000` and use a separate database.

Sign in to save projects to your account. Use **Copy browser projects** from the account menu to bring existing local projects into the account. Cloud project requests are limited to 3 MiB including encoding. Larger local projects can be exported as ZIP.

SwiftLab is a browser IDE with a preview for a supported subset of SwiftUI. The included counter responds to the **+** and **−** buttons.

## Projects

- **New Project** creates a SwiftUI iOS starter with an Xcode project and an `App` source folder. Put additional Swift files inside `App` to include them in the exported iOS target.
- **Open Folder** imports up to 3,000 files or 100 MiB, with nested paths and binary assets preserved. The browser folder picker includes folders containing files. SwiftLab skips dependency caches and Git metadata. Text files up to 1 MiB are editable.
- Use the project selector to reopen saved projects. Guest projects stay in IndexedDB and signed-in projects are saved to PostgreSQL. The project ZIP exports your current source and imported assets for backup or opening in Xcode.
- Choose a Swift file and select **Use for Preview** to change the entry point. **Run** sends the project's Swift text to the preview API and resolves supported parameterless SwiftUI views across up to 256 files and 512 KiB. Diagnostics point at the relevant source file.

The web preview supports the components listed below. Native iOS builds and the iOS Simulator run with Xcode on macOS. [Apple Xcode requirements](https://developer.apple.com/xcode/system-requirements/)

## Run on Windows

1. Start Docker Desktop with the Linux engine.
2. Run `docker compose up --build` from the repository root. The initial build compiles SwiftSyntax and can take several minutes.
3. Open [SwiftLab Studio](http://localhost:3000).
4. Change a label or the counter step and select **Run**. Each run starts from the state declared in the file. Select a row under **Problems** to jump to its position in the editor.

Docker Compose binds the web app to localhost. Use `docker compose down` to stop it. Restarting the app preserves browser projects for that origin. The optional `database` profile starts PostgreSQL for development.

## Deploy to Render and Vercel

Deploy the API first. Render runs ASP.NET Core and the SwiftSyntax executable in one Docker web service. Vercel hosts the Next.js Studio, handles account requests, and forwards preview requests from its server to Render.

### Render

1. In the [Render Dashboard](https://dashboard.render.com), open the Web Service connected to the [SwiftLap repository](https://github.com/Mohammed-Shamaa/SwiftLap), or create one using the **Docker** runtime. For an existing service using another runtime, open **Settings → Build → Source → Edit**, select the same repo, then choose **Docker**. [Change a Render service's runtime](https://render.com/docs/native-runtimes#changing-a-services-runtime)
2. Set the following fields under **Build & Deploy**. The Docker image listens on port `10000`. The first build compiles SwiftSyntax. [Render monorepo settings](https://render.com/docs/monorepo-support#setting-a-root-directory)

   | Field | Value |
   | --- | --- |
   | Branch | `main` |
   | Runtime | Docker |
   | Root Directory | `backend` |
   | Dockerfile Path | `./Dockerfile` |
   | Docker Build Context Directory | `.` |
   | Docker Command | Leave blank to use the image's entrypoint |
   | Health Check Path | `/health` |

3. In the service's **Environment** settings, set `SwiftLab__RequirePreviewToken` to `true`. Generate a random secret with `node -p "require('node:crypto').randomBytes(32).toString('hex')"` and save it as `SwiftLab__PreviewToken`. Use the same value for Vercel's `SWIFTLAB_API_TOKEN`.
4. Deploy the latest commit from `main`. Copy the service's HTTPS URL, then open it with `/health` appended and check for `{"status":"ok"}`.

For a new Blueprint-managed service, `render.yaml` configures the same build and generates the token in Render. On the Free plan, an idle instance can take about a minute to wake. The Studio waits for the API to become healthy if Render returns a loading page. [Render Free plan behavior](https://render.com/docs/free#spinning-down-on-idle)

### Vercel

1. Import the same GitHub repository in [Vercel](https://vercel.com/new). Select **Next.js**, set **Root Directory** to `frontend`, and choose **Node.js 24.x** to match CI. Use `main` for production. The checked-in `vercel.json` supplies the install and build commands, including the bundled Monaco assets through `npm run build`.
2. Leave **Automatically expose System Environment Variables** enabled. Add these variables to **Production** before deploying:

   | Variable | Value |
   | --- | --- |
   | `SWIFTLAB_API_URL` | The Render service's HTTPS origin, such as `https://swiftlap-api.onrender.com` |
   | `SWIFTLAB_API_TOKEN` | The Render `SwiftLab__PreviewToken`, saved as a sensitive variable |

   Set the same variables in **Preview** if branch deploys should also use this API. Redeploy the Studio after changing either value. [Vercel environment variables](https://vercel.com/docs/environment-variables)

3. Open the Vercel URL. Run the sample, press **+**, and replace a supported view with `Slider()` to verify both the interactive preview and diagnostics. The Render `/health` endpoint stays public for platform checks. Direct requests to `/api/v1/preview/parse` require the token.

### Neon PostgreSQL

Copy the PostgreSQL connection string from **Connect** in the Neon console into Vercel's server-side `DATABASE_URL` to enable accounts and project storage. [Get a connection string from Neon](https://neon.com/docs/connect/connect-from-any-app#get-a-connection-string-from-the-neon-console)

## Preview language

| Feature | Supported syntax |
| --- | --- |
| Views | An entry `struct Name: View` with one `var body: some View`. If the entry file defines several views, `ContentView` is preferred. Other supported views can be called without arguments |
| Layout | `VStack`, `HStack`, `ZStack`, vertical `ScrollView`, `Spacer()`, and `Divider()`. `VStack` and `HStack` accept integer `spacing:` |
| Text | Single-line quoted strings and interpolation of supported state properties in `Text` |
| Buttons | A literal title, followed by `{}`, `{ count += N }`, or `{ count -= N }` |
| Form controls | `TextField("Name", text: $name)` and `Toggle("Alerts", isOn: $enabled)` with entry view bindings |
| State | String and Boolean `@State` properties on the entry view, plus the optional integer `count` bounded to ±1,000,000 |
| Modifiers | `padding`, `cornerRadius`, `font`, `foregroundColor`, `foregroundStyle`, `background` |

Spacing, padding and corner radius use integer values from 0 to 400. Fonts support `.body`, `.title`, `.headline`, `.caption`, and `.largeTitle`. Colors support `.blue`, `.indigo`, `.orange`, `.red`, `.green`, `.gray`, `.white`, and `.black`. Styles are flattened onto the rendered view, so modifier order can differ from SwiftUI. The structured preview does not execute Swift, and unsupported expressions return diagnostics.

An entry view that declares `@StateObject` uses the browser interpreter. This path reads the selected project sources and interprets a bounded subset of Swift declarations, expressions, SwiftUI views and actions. It supports named raster images in `.xcassets`, observed objects, state bindings, button labels, `ForEach`, sheets, navigation destinations, and alerts used by the Campus Café flow. Pressing **Run** starts a fresh session. Images stay in the browser, and app code has no access to browser, filesystem, or network APIs through the interpreter.

The interactive path allows up to 512 Swift files and 2 MiB of Swift source, with a bounded execution budget. `NavigationLink(destination:)` evaluates the destination when opened, so a large catalogue does not build every detail screen before navigation. Unsupported types, methods, expressions and modifiers return diagnostics. App interactions remain session state unless the app explicitly saves through the supported UserDefaults adapter.

The browser interpreter also supports `TabView` (String or numeric selection tags), menu and segmented `Picker`, bound `Slider` and `Stepper`, determinate/indeterminate `ProgressView`, and `LazyVGrid` with flexible, fixed, or adaptive GridItems. Inactive tabs retain their view state and scroll containers. Layouts approximate SwiftUI in HTML; grids currently render their items eagerly. Native iOS behavior and full SwiftUI coverage are outside this browser runtime.

Local source libraries imported with the project can provide global helper functions, model extensions, and reusable `extension View` methods. Multiple extensions of the same type are merged. SwiftPM manifests and `Tests` directories are excluded from the UI interpreter. This does not implement Swift's module isolation, generic UI frameworks, native/binary dependencies, or downloading external SwiftUI packages into the browser. The official Linux compiler separately handles compatible SwiftPM console packages and public GitHub dependencies.

`frontend/e2e/fixtures/trailboard.ts` defines TrailBoard, a complete SwiftPM UI example with a local TrailKit library, more than 170 source files, and 160 navigable routes. Its browser test imports those files through Open Folder, checks tabs, search, controls, scrolling, swipe-back and Done, and verifies that the stored sources match the originals. Linux WebKit checks run with CityHop and HabitTracker on main and after a matching successful Vercel deployment.

## Architecture and checks

Ice Cubes compatibility is incremental. The unchanged `PlaceholderView.swift` fixture at `frontend/e2e/fixtures/icecubes-placeholder` comes from upstream commit `98098b9c4b5928f89f338203193c2bf40ab7f38c`, with its AGPL license and provenance. It covers the title/systemImage/description overload of `ContentUnavailableView`. Parameterized entry views can use their matching original `#Preview { EntryView(...) }` arguments. Unrelated previews remain unevaluated. Select a self-contained SwiftUI file and click **Preview file only** to exclude unrelated Swift files and native targets explicitly. The preview displays a scope notice; **Run** restores project scope. Other Swift dependencies are unavailable in file-only mode. This does not enable execution of the complete Ice Cubes app. SF Symbol rendering uses browser vector approximations for supported symbols.

The MIT-licensed [WeSplit by Mariaelena Silveira](https://github.com/mariaelenasilveira/weSplit), pinned at `7fe4d2203f2643185a9f58ec879d8a08bf71bf99`, is preserved without source changes in `frontend/e2e/fixtures/WeSplit.zip`, including its license. Regression tests cover numeric TextField bindings, integer percent/currency text formatting, Boolean FocusState and Done, implicit ForEach picker tags, and navigation-style pickers. The browser locale adapter currently uses `en-US`/`USD`; it does not implement Foundation's full Locale or FormatStyle APIs. The application's original bill-splitting formula is preserved, including its `numberOfPeople + 2` calculation.

The Next.js Studio sends text to a same-origin proxy. ASP.NET Core passes that source to a separate SwiftSyntax executable over standard input. The worker returns a versioned JSON tree or source diagnostics. The web app validates the response and renders it through allowlisted React components. The phone frame is a browser preview.

```powershell
cd frontend
npm ci
npm run typecheck
npm run lint
npm test
npm run build
cd ..
dotnet build backend/SwiftLab.slnx -c Release
swift test --package-path backend/workers/swift-parser
```

Use Swift 6.2 on Linux or macOS for the last command. GitHub Actions also builds the exported starter with the iOS simulator SDK on macOS. Account and project synchronization APIs, full SwiftUI coverage, and isolated hosted execution are future milestones.

With Compose running, run `npx playwright install chromium` and `npm run test:e2e` from `frontend` to check the full editor-to-preview flow in Chromium.

Set `SWIFTLAB_CAFE_DIR` to the extracted original Campus Café project folder to include the browser test for its images, quantity changes, cart, invoice, and confirmation. The test imports that folder without editing it.

## SwiftLab AI chat

Set these server-side environment variables on the Vercel frontend project and
redeploy. Keep the API key in Vercel as a sensitive Production variable.

```dotenv
GoogleAI__ApiKey=<Gemini API key>
GoogleAI__Enabled=true
GoogleAI__GeminiModel=gemini-3.5-flash
GoogleAI__FallbackModel=gemini-3.5-flash-lite
GoogleAI__FallbackModel2=gemini-3.1-flash-lite
```

Open a project, then click **AI Chat**. Sign-in and the existing PostgreSQL
configuration are required. The chat supports JPG, PNG and WebP up to 2 MiB
and sends source from the open file only when the user checks the include
option. Messages, selected source, and attachments are sent to Gemini.
Conversation history is kept in the editor session, and the most recent image
can be included for follow-up questions. SwiftLab limits each account to 20
provider attempts per UTC day. Gemini availability, quota, and billing depend
on the Google AI project associated with the API key.
