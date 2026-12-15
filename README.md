# SwiftLab Studio

SwiftLab is a browser playground for a supported subset of SwiftUI. Edit `ContentView.swift`, select **Run**, and interact with your view in the phone preview. The included counter responds to the **+** and **−** buttons.

## Run on Windows

1. Start Docker Desktop with the Linux engine.
2. Run `docker compose up --build` from the repository root. The initial build compiles SwiftSyntax and can take several minutes.
3. Open [SwiftLab Studio](http://localhost:3000).
4. Change a label or the counter step and select **Run**. Each run starts from the state declared in the file. Select a row under **Problems** to jump to its position in the editor.

Docker Compose binds the web app to localhost. Use `docker compose down` to stop it. Restarting the app preserves the browser's draft for that origin. For development, the optional `database` profile starts PostgreSQL. This slice stores drafts in the browser and does not connect to PostgreSQL.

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
